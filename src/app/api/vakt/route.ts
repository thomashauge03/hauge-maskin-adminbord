import { env } from '@/lib/env'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { hentTokenKart, tokenFor } from '@/lib/kontoar'
import { lesSpørring } from '@/lib/plattform/supabase-api'
import { APPER } from '@/lib/klientfeil'
import { registrerFeil } from '@/lib/feilregister'
import { DATABASER, LOGG_SQL, PGNET_SQL, erNede, tolkLoggRad, vindu, type LoggRad } from '@/lib/vakt'

/* ═══════════════════════════════════════════════════════════
   Vaktrunden, kalt av pg_cron i navet hvert kvarter (0042_vakt.sql).

   1. Sjekker at hver app svarer. En app som ikke gjør det, får en åpen
      rad i public.nedetid, og triggeren der legger en sak i Innboks.
   2. Henter feil fra Supabase-loggene i alle sju databasene: Postgres,
      edge-funksjoner og API. Dekker grus, rørlager og tilbudssystemet, som
      ikke har serverkode på Vercel, uten å røre appene.
   3. Henter pg_net-kall som feilet. pg_cron kaller en jobb «succeeded»
      når kallet er sendt, ikke når appen svarte.

   Uavhengig av HM_VERCEL_TOKEN med vilje: det tokenet var ugyldig da dette
   ble laget, og da så statusmålingen ingenting på Vercel-siden.
   ═══════════════════════════════════════════════════════════ */

export const maxDuration = 60

async function svarFra(url: string): Promise<{ status: number | null; melding: string }> {
  try {
    const svar = await fetch(url, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(15_000) })
    await svar.body?.cancel()
    return { status: svar.status, melding: `HTTP ${svar.status}` }
  } catch (e) {
    return { status: null, melding: e instanceof Error ? e.message : String(e) }
  }
}

async function sjekkApper() {
  const resultat = await Promise.all(
    Object.entries(APPER).map(async ([vert, app]) => {
      const url = `https://${vert}/`
      let svar = await svarFra(url)
      // Ett nytt forsøk før noen varsles: en kald start eller et nettblaff
      // skal ikke vekke noen.
      if (erNede(svar.status)) {
        await new Promise((r) => setTimeout(r, 5_000))
        svar = await svarFra(url)
      }
      return { app, url, nede: erNede(svar.status), melding: svar.melding.slice(0, 300) }
    }),
  )

  // Samme app kan ha to adresser (qr-admin). Nede bare hvis alle er nede.
  const perApp = new Map<string, (typeof resultat)[number]>()
  for (const r of resultat) {
    const før = perApp.get(r.app)
    if (!før || (før.nede && !r.nede)) perApp.set(r.app, r)
  }

  for (const r of perApp.values()) {
    if (r.nede) {
      // Den unike indeksen på åpne rader gjør at en app som fortsatt er
      // nede, ikke får en ny rad: innsettingen avvises, og det er greit.
      await supabaseAdmin.from('nedetid').insert({ app: r.app, adresse: r.url, melding: r.melding })
    } else {
      await supabaseAdmin.from('nedetid').update({ slutt: new Date().toISOString() }).eq('app', r.app).is('slutt', null)
    }
  }
  return [...perApp.values()].filter((r) => r.nede).map((r) => r.app)
}

async function hentLogger(token: string, ref: string, fra: Date, til: Date): Promise<LoggRad[] | string> {
  const url =
    `https://api.supabase.com/v1/projects/${ref}/analytics/endpoints/logs` +
    `?sql=${encodeURIComponent(LOGG_SQL)}&iso_timestamp_start=${fra.toISOString()}&iso_timestamp_end=${til.toISOString()}`
  try {
    const svar = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(15_000) })
    const json = (await svar.json()) as { result?: LoggRad[]; error?: unknown; message?: string }
    if (!svar.ok || json.error) return String(json.message ?? JSON.stringify(json.error)).slice(0, 200)
    return json.result ?? []
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}

async function sjekkDatabaser(fra: Date, til: Date) {
  const { data } = await supabaseAdmin
    .from('systemer')
    .select('supabase_prosjekt_ref, konto_id')
    .eq('aktiv', true)
    .not('supabase_prosjekt_ref', 'is', null)
  const kontoFor = new Map<string, string | null>()
  for (const s of data ?? []) {
    if (!kontoFor.has(s.supabase_prosjekt_ref)) kontoFor.set(s.supabase_prosjekt_ref, s.konto_id)
  }

  const tokenKart = await hentTokenKart()
  const rapport: Record<string, string | number> = {}

  // Én database om gangen: logg-API-et ratebegrenser hardt ved mange kall
  // på rad, og en runde har god tid.
  for (const [ref, navn] of Object.entries(DATABASER)) {
    const token = tokenFor(tokenKart, kontoFor.get(ref) ?? null)
    if (!token) {
      rapport[navn] = 'ingen token'
      continue
    }

    let funnet = 0
    const logger = await hentLogger(token, ref, fra, til)
    if (typeof logger === 'string') {
      rapport[navn] = `logger: ${logger}`
    } else {
      for (const rad of logger) {
        const { feil, antall } = tolkLoggRad(rad)
        if (await registrerFeil(navn, feil, 'database', antall)) funnet += 1
      }
    }

    // Ikke alle basene har pg_net (qr har det ikke). Å spørre likevel ville
    // gitt en Postgres-feil i loggen der, som neste runde meldte som en feil.
    const harPgnet = await lesSpørring<{ finnes: boolean }>(
      token,
      ref,
      "select to_regclass('net._http_response') is not null as finnes",
    )
    const pgnet =
      harPgnet.ok && harPgnet.data[0]?.finnes
        ? await lesSpørring<{ status: string; melding: string; n: number }>(token, ref, PGNET_SQL, [
            fra.toISOString(),
            til.toISOString(),
          ])
        : null
    if (pgnet?.ok) {
      for (const r of pgnet.data) {
        const feil = { melding: `pg_net: ${r.status} ${r.melding}`.trim(), kilde: 'net._http_response', stakk: null, sti: null }
        if (await registrerFeil(navn, feil, 'database', r.n)) funnet += 1
      }
    }

    if (rapport[navn] === undefined) rapport[navn] = funnet
    await new Promise((r) => setTimeout(r, 1_500))
  }
  return rapport
}

export async function POST(request: Request) {
  const oppgitt = request.headers.get('authorization')
  if (!env.VAKT_NOKKEL || oppgitt !== `Bearer ${env.VAKT_NOKKEL}`) {
    return Response.json({ feil: 'Ikke autorisert' }, { status: 401 })
  }

  const { fra, til } = vindu(new Date())
  const [nede, databaser] = await Promise.all([sjekkApper(), sjekkDatabaser(fra, til)])
  return Response.json({ ok: true, vindu: { fra, til }, nede, databaser })
}

import { lagServerKlient } from '@/lib/supabase/server'
import { alleRader } from '@/lib/supabase/alle-rader'
import { isoDato, ukestart } from '@/lib/format'
import 'server-only'

/** Det som skrives inn og kan endres. Resten av raden settes av systemet. */
export type Gjøremålsfelter = {
  tittel: string
  notat: string | null
  /** ÅÅÅÅ-MM-DD, eller null for uten frist. */
  frist: string | null
  viktig: boolean
  systemId: string | null
}

export type Gjøremål = Gjøremålsfelter & {
  id: string
  gjort: string | null
  /** Når oppfølgingen startet, eller null. Slås av og på for seg, som `gjort`. */
  oppfølgingSiden: string | null
  opprettet: string
  /**
   * Satt når gjøremålet hører til Techauge, lagt inn fra Techauge-adminsiden
   * (techauge-admin, samme tabell). Valgfri fordi gjøremål laget her aldri har
   * den, og fordi den mangler helt før 0034 er kjørt.
   */
  techauge?: Techaugemerke | null
}

export type Techaugemerke = { kundeId: string | null; etikett: string }

/** Et system man kan knytte et gjøremål til. Bare det lista trenger. */
export type Systemvalg = { id: string; navn: string }

type GjøremålRad = {
  id: string
  tittel: string
  notat: string | null
  frist: string | null
  viktig: boolean
  system_id: string | null
  gjort: string | null
  under_oppfolging_siden: string | null
  opprettet: string
}

const KOLONNER = 'id, tittel, notat, frist, viktig, system_id, gjort, under_oppfolging_siden, opprettet'

function fraRad(r: GjøremålRad): Gjøremål {
  return {
    id: r.id,
    tittel: r.tittel,
    notat: r.notat,
    frist: r.frist,
    viktig: r.viktig,
    systemId: r.system_id,
    gjort: r.gjort,
    oppfølgingSiden: r.under_oppfolging_siden,
    opprettet: r.opprettet,
  }
}

/**
 * Henter alle den innloggedes gjøremål, åpne og gjorte, og systemene de kan
 * knyttes til.
 *
 * Alle gjorte, ikke bare de siste: lista er en logg over hva som er gjort,
 * og skal vare. Før ble bare de hundre siste hentet, og det eldste forsvant
 * stille. Gjennom alleRader, fordi PostgREST kapper ved tusen uten å si fra.
 *
 * Med sesjonsklienten, ikke service role: radsikkerheten er det som holder
 * listene adskilt, og service role ville gått rett forbi den. Derfor heller
 * ingen eier-filter her – det ville bare skjult en feil i policyen.
 */
export async function hentGjøremål(): Promise<{
  liste: Gjøremål[]
  systemer: Systemvalg[]
  idag: string
  mandag: string
}> {
  const supabase = await lagServerKlient()

  const [rader, systemer] = await Promise.all([
    alleRader('gjøremål', (fra, til) =>
      supabase
        .from('gjoremal')
        .select(KOLONNER)
        // Unik nøkkel sist, ellers kan en rad komme med to ganger eller
        // falle ut mellom to sider.
        .order('opprettet', { ascending: false })
        .order('id')
        .range(fra, til),
    ),
    // Også inaktive: et gjøremål kan gjelde et system som er satt på pause,
    // og navnet skal vises på det.
    supabase.from('systemer').select('id, navn, aktiv').order('sortering').order('navn'),
  ])

  if (systemer.error) throw new Error(`Kunne ikke hente systemene: ${systemer.error.message}`)

  const merker = await hentTechaugemerker(supabase)
  const naa = Date.now()
  return {
    liste: (rader as GjøremålRad[]).map((r) => ({ ...fraRad(r), techauge: merker.get(r.id) ?? null })),
    systemer: (systemer.data ?? []).map((s) => ({ id: s.id as string, navn: s.navn as string })),
    // Her og ikke i lista: klokka leses én gang, på serveren, så server og
    // nettleser er enige om hvilken dag og uke det er når siden hydreres.
    idag: isoDato(naa),
    mandag: ukestart(naa),
  }
}

/**
 * Hvilke gjøremål som er Techauge sine, og for hvilken kunde.
 *
 * Eget oppslag og ikke med i KOLONNER: står ikke 0034 i databasen ennå,
 * finnes ikke `firma`, og da ville hele lista feilet. Her blir det bare
 * ingen merker. Kundenavnene ser bare admins med Techauge-tilgang; andre
 * får «Techauge» uten navn, fordi radsikkerheten gir dem tom kundeliste.
 */
async function hentTechaugemerker(
  supabase: Awaited<ReturnType<typeof lagServerKlient>>,
): Promise<Map<string, Techaugemerke>> {
  const ut = new Map<string, Techaugemerke>()
  const { data, error } = await supabase
    .from('gjoremal')
    .select('id, kunde_id')
    .eq('firma', 'techauge')
    .order('id')
    .limit(1000)
  if (error || !data?.length) return ut

  const kunder = new Map<string, string>()
  const kundeIder = [...new Set(data.map((r) => r.kunde_id).filter((k): k is string => !!k))]
  if (kundeIder.length) {
    const svar = await supabase.from('techauge_kunder').select('id, navn').in('id', kundeIder)
    for (const k of svar.data ?? []) kunder.set(k.id as string, k.navn as string)
  }

  for (const r of data) {
    const navn = r.kunde_id ? kunder.get(r.kunde_id as string) : undefined
    ut.set(r.id as string, {
      kundeId: (r.kunde_id as string | null) ?? null,
      etikett: navn ? `Techauge · ${navn}` : 'Techauge',
    })
  }
  return ut
}

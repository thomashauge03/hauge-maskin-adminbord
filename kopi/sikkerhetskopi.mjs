// Ukentlig sikkerhetskopi av alle Supabase-prosjektene i registeret.
//
//   npm run kopi
//
// Kjøres av Oppgaveplanlegging i Windows (kopi/planlegg.ps1), uten at noen
// sitter ved PC-en. Alle prosjektene er på gratisplanen, og der har Supabase
// ingen kopier å gi tilbake: en feil migrering i navet ville tatt brøyting,
// kalender, innboks, varsling og jakt på en gang.
//
// Hva som tas med, per prosjekt (én kryptert fil, <mappe>/<dato>/<navn>.hmkopi):
//   * skjemaet som SQL (tabeller, funksjoner, policyer, rettigheter)
//   * alle rader i appenes egne skjema, pluss auth.users, auth.identities,
//     storage.buckets, storage.objects, cron.job og migrasjonslista
//   * sekvensverdiene
// Filene i lagringsbøttene lagres for seg i <mappe>/filer, ett eksemplar per
// innhold, så en PDF som ligger i ti ukekopier bare tar plass én gang.
//
// Kvitteringen skrives til public.sikkerhetskopier i navet, og adminbordet viser
// den på forsiden. Selve dataene forlater aldri PC-en.

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, appendFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { api, kopimappe, lagNavet, lagTokenkilde, les, lesMiljo, OFFENTLIG_FIL, vask } from './felles.mjs'
import { FILER, SEKVENSER, SKJEMA_SQL, TABELLER, dataSql, grupper, sideSql } from './katalog.mjs'
import { krypter, sha256 } from './krypto.mjs'

const BEHOLD_UKER = Number(process.env.HM_KOPI_BEHOLD || 26)
const SIDE = 5000

const mappe = kopimappe()
mkdirSync(mappe, { recursive: true })
const loggfil = join(mappe, 'logg.txt')

function logg(...deler) {
  const linje = `${new Date().toISOString()} ${vask(deler.join(' '))}`
  console.log(linje)
  try {
    appendFileSync(loggfil, linje + '\n')
  } catch {
    /* loggen er en hjelp, ikke en forutsetning */
  }
}

function stempel(d = new Date()) {
  const p = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(d)
  const v = Object.fromEntries(p.map((x) => [x.type, x.value]))
  return `${v.year}-${v.month}-${v.day}_${v.hour}${v.minute}`
}

/* Skriver via en midlertidig fil, så en avbrutt kjøring aldri etterlater en halv kopi med riktig navn. */
function skrivTrygt(fil, data) {
  const tmp = fil + '.tmp'
  writeFileSync(tmp, data)
  renameSync(tmp, fil)
}

async function hentRader(token, ref, tabeller) {
  const { grupper: g, store } = grupper(tabeller)
  const rader = new Map()
  for (const gruppe of g) {
    const [rad] = await les(token, ref, dataSql(gruppe))
    gruppe.forEach((t, i) => rader.set(t, rad[`k${i}`]))
  }
  for (const t of store) {
    const sider = []
    for (let fra = 0; ; fra += SIDE) {
      const [rad] = await les(token, ref, sideSql(t, SIDE, fra))
      const tekst = rad.k0
      if (tekst === '[]') break
      sider.push(tekst.slice(1, -1))
      if (JSON.parse(tekst).length < SIDE) break
    }
    rader.set(t, '[' + sider.filter(Boolean).join(',') + ']')
  }
  return rader
}

async function tjenestenokkel(token, ref) {
  const nokler = JSON.parse(await api(token, `/projects/${ref}/api-keys?reveal=true`))
  const n = nokler.find((k) => k.name === 'service_role') ?? nokler.find((k) => k.type === 'secret')
  if (!n?.api_key) throw new Error('fant ingen service-nøkkel for fillagringen')
  return n.api_key
}

/**
 * Laster ned filene som er nye eller endret siden sist. Indeksen kobler
 * (fil, etag, størrelse) til innholdet uten å lagre filnavnene i klartekst:
 * navnene sier mye om kundene («Fremdriftsplan VA Skardheie.pdf»).
 */
async function kopierFiler(token, ref, offentlig, filmappe, indeks) {
  const filer = await les(token, ref, FILER)
  if (!filer.length) return { liste: [], nye: 0, byte: 0 }
  const nokkel = await tjenestenokkel(token, ref)
  const liste = []
  let nye = 0
  let byte = 0
  for (const f of filer) {
    const merke = sha256(`${ref}\n${f.botte}\n${f.navn}\n${f.etag}\n${f.storrelse}\n${f.endret}`)
    let innhold = indeks[merke]
    if (!innhold || !existsSync(join(filmappe, innhold + '.hmkopi'))) {
      const sti = f.navn.split('/').map(encodeURIComponent).join('/')
      const r = await fetch(`https://${ref}.supabase.co/storage/v1/object/authenticated/${encodeURIComponent(f.botte)}/${sti}`, {
        headers: { apikey: nokkel, Authorization: 'Bearer ' + nokkel },
        signal: AbortSignal.timeout(120_000),
      })
      if (!r.ok) throw new Error(`fil i ${f.botte} svarte HTTP ${r.status}`)
      const data = Buffer.from(await r.arrayBuffer())
      innhold = sha256(data)
      const mal = join(filmappe, innhold + '.hmkopi')
      if (!existsSync(mal)) {
        skrivTrygt(mal, krypter(data, offentlig))
        nye++
        byte += data.length
      }
      indeks[merke] = innhold
    }
    liste.push({ botte: f.botte, navn: f.navn, type: f.type, storrelse: Number(f.storrelse), innhold })
  }
  return { liste, nye, byte }
}

async function kopierProsjekt({ ref, navn, kontoId }, ctx) {
  const token = await ctx.tokenFor(ref, kontoId)
  const tabeller = await les(token, ref, TABELLER)
  const skjema = (await les(token, ref, SKJEMA_SQL)).map((r) => r.sql)
  const sekvenser = await les(token, ref, SEKVENSER)
  const rader = await hentRader(token, ref, tabeller)
  const filer = await kopierFiler(token, ref, ctx.offentlig, ctx.filmappe, ctx.indeks)

  // Settes sammen som tekst: radene er allerede ferdig JSON fra Postgres, og
  // skulle ikke gjennom JSON.parse og tilbake (tall med mange desimaler).
  let antallRader = 0
  const deler = tabeller.map((t) => {
    const r = rader.get(t)
    antallRader += JSON.parse(r).length
    const { kolonner, skjema: s, tabell } = t
    return `{"skjema":${JSON.stringify(s)},"tabell":${JSON.stringify(tabell)},"kolonner":${JSON.stringify(kolonner)},"rader":${r}}`
  })
  const tekst = `{"format":"hm-sikkerhetskopi","versjon":1,"ref":${JSON.stringify(ref)},` +
    `"navn":${JSON.stringify(navn)},"tatt":${JSON.stringify(new Date().toISOString())},` +
    `"skjema":${JSON.stringify(skjema)},"sekvenser":${JSON.stringify(sekvenser)},` +
    `"filer":${JSON.stringify(filer.liste)},"tabeller":[${deler.join(',')}]}`
  JSON.parse(tekst) // en kopi som ikke kan leses tilbake, er verre enn ingen

  const kryptert = krypter(Buffer.from(tekst, 'utf8'), ctx.offentlig)
  const filnavn = `${navn[0].replace(/[^a-z0-9æøå-]+/gi, '-').toLowerCase()}-${ref}.hmkopi`
  skrivTrygt(join(ctx.ukemappe, filnavn), kryptert)

  return {
    ref,
    navn: navn.join(', '),
    fil: filnavn,
    tabeller: tabeller.length,
    rader: antallRader,
    skjemalinjer: skjema.length,
    filer: filer.liste.length,
    nyeFiler: filer.nye,
    byte: kryptert.length + filer.byte,
    sha256: sha256(kryptert),
  }
}

function ryddGamle() {
  const uker = readdirSync(mappe)
    .filter((d) => /^\d{4}-\d{2}-\d{2}_\d{4}$/.test(d) && existsSync(join(mappe, d, 'manifest.json')))
    .sort()
  for (const d of uker.slice(0, Math.max(0, uker.length - BEHOLD_UKER))) {
    rmSync(join(mappe, d), { recursive: true, force: true })
    logg('slettet gammel kopi', d)
  }
}

async function main() {
  const miljo = lesMiljo()
  const navet = lagNavet(miljo)
  const tokenFor = lagTokenkilde(navet, miljo.kryptonokkel)

  const [kjoring] = await navet('sikkerhetskopier', {
    metode: 'POST', kropp: { maskin: hostname(), mappe }, prefer: 'return=representation',
  })
  const avslutt = (felt) =>
    navet(`sikkerhetskopier?id=eq.${kjoring.id}`, { metode: 'PATCH', kropp: { ferdig: new Date().toISOString(), ...felt } })

  const offentligSti = join(mappe, OFFENTLIG_FIL)
  if (!existsSync(offentligSti)) {
    const melding = 'Nøkkelen mangler. Kjør «npm run kopi:nokkel» i hauge-maskin-adminbord en gang og velg en passordfrase.'
    logg(melding)
    await avslutt({ status: 'feil', melding })
    process.exitCode = 1
    return
  }

  const ukemappe = join(mappe, stempel())
  const filmappe = join(mappe, 'filer')
  mkdirSync(ukemappe, { recursive: true })
  mkdirSync(filmappe, { recursive: true })
  const indeksfil = join(filmappe, 'indeks.json')
  const indeks = existsSync(indeksfil) ? JSON.parse(readFileSync(indeksfil, 'utf8')) : {}

  const systemer = await navet('systemer?select=navn,supabase_prosjekt_ref,konto_id&supabase_prosjekt_ref=not.is.null&order=sortering')
  const prosjekter = new Map()
  for (const s of systemer) {
    const p = prosjekter.get(s.supabase_prosjekt_ref) ?? { ref: s.supabase_prosjekt_ref, navn: [], kontoId: s.konto_id }
    p.navn.push(s.navn)
    prosjekter.set(p.ref, p)
  }

  const ctx = { tokenFor, offentlig: readFileSync(offentligSti, 'utf8'), ukemappe, filmappe, indeks }
  const resultat = []
  for (const p of prosjekter.values()) {
    const start = Date.now()
    try {
      const r = await kopierProsjekt(p, ctx)
      resultat.push({ ...r, sekunder: Math.round((Date.now() - start) / 1000) })
      logg('ok', r.navn, `${r.tabeller} tabeller, ${r.rader} rader, ${r.filer} filer`)
    } catch (e) {
      resultat.push({ ref: p.ref, navn: p.navn.join(', '), feil: vask(e.message).slice(0, 500) })
      logg('FEIL', p.navn.join(', '), e.message)
    }
    skrivTrygt(indeksfil, JSON.stringify(indeks))
  }

  const feilet = resultat.filter((r) => r.feil)
  const byte = resultat.reduce((s, r) => s + (r.byte || 0), 0)
  writeFileSync(join(ukemappe, 'manifest.json'), JSON.stringify({ tatt: new Date().toISOString(), prosjekter: resultat }, null, 2))
  if (feilet.length < resultat.length) ryddGamle()

  const totalt = readdirSync(mappe, { recursive: true })
    .map((f) => { try { return statSync(join(mappe, f)).size } catch { return 0 } })
    .reduce((a, b) => a + b, 0)

  await avslutt({
    status: feilet.length === 0 ? 'ok' : feilet.length < resultat.length ? 'delvis' : 'feil',
    byte,
    prosjekter: resultat,
    melding: feilet.length
      ? `${feilet.length} av ${resultat.length} prosjekter feilet.`
      : `Alle ${resultat.length} prosjektene er tatt. Mappa bruker ${(totalt / 1048576).toFixed(0)} MB totalt.`,
  })
  logg(`ferdig: ${resultat.length - feilet.length} av ${resultat.length} ok, ${(byte / 1048576).toFixed(1)} MB nytt`)
  if (feilet.length) process.exitCode = 1
}

main().catch(async (e) => {
  logg('STOPPET', e.message)
  process.exitCode = 1
})

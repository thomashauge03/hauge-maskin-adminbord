// Åpner en sikkerhetskopi og gjør den om til noe som kan brukes.
//
//   npm run kopi:gjenopprett -- <kopi.hmkopi> --ut <mappe>
//       Pakker ut: skjema.sql, data/<skjema>.<tabell>.json, filer/<bøtte>/...,
//       og gjenopprett.sql (skjema og data) for SQL-editoren i et TOMT prosjekt.
//
//   npm run kopi:gjenopprett -- <kopi.hmkopi> --til-prosjekt <ref>
//       Legger kopien rett inn i et tomt Supabase-prosjekt via Management-API-et,
//       og laster filene opp igjen. Nekter hvis prosjektet har data i appenes
//       tabeller fra før, med mindre --tving er med.
//
// Passordfrasen til den private nøkkelen spørres etter (eller leses fra
// SIKKERHETSKOPI_PASSFRASE i økta). Det som pakkes ut, er klartekst: slett
// mappa når du er ferdig.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { randomBytes } from 'node:crypto'
import { api, kopimappe, lagNavet, lagTokenkilde, lesMiljo, PRIVAT_FIL, vask } from './felles.mjs'
import { tabellnavn } from './katalog.mjs'
import { dekrypter, lasOppPrivat } from './krypto.mjs'
import { spørSkjult } from './sporsmal.mjs'

/**
 * Finner den rå teksten til hver tabells «rader» uten å gå via JSON.parse.
 * Kopien er satt sammen av Postgres sin egen JSON-tekst, og et numeric med 20
 * sifre skal tilbake som 20 sifre, ikke som et flyttall.
 */
export function raaRader(tekst) {
  const ut = []
  const stabel = [] // { type: '{' | '[', nokkel, index }
  let i = 0
  let sisteStreng = null
  let ventVerdi = false
  let start = -1
  while (i < tekst.length) {
    const c = tekst[i]
    if (c === '"') {
      let j = i + 1
      while (tekst[j] !== '"') j += tekst[j] === '\\' ? 2 : 1
      const topp = stabel[stabel.length - 1]
      if (topp?.type === '{' && !ventVerdi) sisteStreng = JSON.parse(tekst.slice(i, j + 1))
      i = j + 1
      continue
    }
    if (c === ':') {
      ventVerdi = true
      stabel[stabel.length - 1].nokkel = sisteStreng
      i++
      continue
    }
    if (c === ',') {
      ventVerdi = false
      i++
      continue
    }
    if (c === '{' || c === '[') {
      // root { -> tabeller [ -> tabell { -> rader [
      const sti = stabel.map((s) => s.nokkel ?? '').join('/')
      if (c === '[' && stabel.length === 3 && stabel[2].nokkel === 'rader' && sti === 'tabeller//rader') start = i
      stabel.push({ type: c, nokkel: null })
      ventVerdi = false
      i++
      continue
    }
    if (c === '}' || c === ']') {
      stabel.pop()
      if (c === ']' && stabel.length === 3 && start >= 0) {
        ut.push(tekst.slice(start, i + 1))
        start = -1
      }
      ventVerdi = false
      i++
      continue
    }
    i++
  }
  return ut
}

export function apneKopi(fil, privatNokkel) {
  const tekst = dekrypter(fil, privatNokkel).toString('utf8')
  const kopi = JSON.parse(tekst)
  if (kopi.format !== 'hm-sikkerhetskopi' || kopi.versjon !== 1) throw new Error('Ukjent kopiformat')
  const raa = raaRader(tekst)
  if (raa.length !== kopi.tabeller.length) throw new Error('Fant ikke radene til alle tabellene')
  kopi.tabeller.forEach((t, i) => (t.raa = raa[i]))
  return kopi
}

function dollar(tekst) {
  let tag
  do tag = `$hm${randomBytes(4).toString('hex')}$`
  while (tekst.includes(tag))
  return tag + tekst + tag
}

const id = (s) => `"${String(s).replace(/"/g, '""')}"`

// Supabase lager disse selv i et nytt prosjekt. Dataene settes inn uten å
// overskrive noe, og storage.objects fylles av opplastingen, ikke av SQL.
const UTEN_KONFLIKT = new Set(['auth.users', 'auth.identities', 'storage.buckets', 'supabase_migrations.schema_migrations'])
const HOPP_OVER = new Set(['storage.objects', 'cron.job'])

/** Innsetting i biter, hver med triggere og fremmednøkler slått av. */
export function dataSetninger(kopi, { bit = 500 } = {}) {
  const ut = []
  for (const t of kopi.tabeller) {
    const navn = `${t.skjema}.${t.tabell}`
    if (HOPP_OVER.has(navn)) continue
    const rader = JSON.parse(t.raa)
    if (!rader.length) continue
    const kol = t.kolonner.filter((k) => !k.generert).map((k) => id(k.navn)).join(', ')
    const overstyr = t.kolonner.some((k) => k.identitet === 'a') ? ' overriding system value' : ''
    const konflikt = UTEN_KONFLIKT.has(navn) ? ' on conflict do nothing' : ''
    // Bitene lages av rå tekst når tabellen får plass i én, ellers via parse.
    const biter = rader.length <= bit ? [t.raa] : []
    if (!biter.length) {
      for (let i = 0; i < rader.length; i += bit) biter.push(JSON.stringify(rader.slice(i, i + bit)))
    }
    for (const b of biter) {
      ut.push({
        tabell: navn,
        sql: `set local session_replication_role = replica;\n` +
          `insert into ${tabellnavn(t.skjema, t.tabell)} (${kol})${overstyr}\n` +
          `select ${kol} from json_populate_recordset(null::${tabellnavn(t.skjema, t.tabell)}, ${dollar(b)}::json)${konflikt};`,
      })
    }
  }
  for (const s of kopi.sekvenser) {
    if (s.verdi != null) {
      ut.push({ tabell: `${s.skjema}.${s.navn}`, sql: `select setval('${tabellnavn(s.skjema, s.navn).replace(/'/g, "''")}', ${Number(s.verdi)}, true);` })
    }
  }
  const jobber = kopi.tabeller.find((t) => t.skjema === 'cron' && t.tabell === 'job')
  for (const j of jobber ? JSON.parse(jobber.raa) : []) {
    ut.push({ tabell: 'cron.job', sql: `select cron.schedule(${dollar(j.jobname ?? `jobb-${j.jobid}`)}, ${dollar(j.schedule)}, ${dollar(j.command)});` })
  }
  return ut
}

const FINNES = /already exists|finnes allerede|duplicate key value|multiple primary keys/i

/**
 * Kjører skjemaet i runder. Visninger og funksjoner kan avhenge av hverandre
 * begge veier, og katalogen sier ikke alltid hvilken vei. Det som feiler, prøves
 * igjen så lenge en runde fikk noe nytt gjennom.
 */
export async function kjorSkjema(setninger, kjor) {
  let igjen = setninger.map((sql) => ({ sql, feil: null }))
  for (let runde = 1; igjen.length; runde++) {
    const neste = []
    for (const s of igjen) {
      try {
        await kjor('set local check_function_bodies = off;\n' + s.sql)
      } catch (e) {
        if (FINNES.test(e.message)) continue
        neste.push({ sql: s.sql, feil: e.message })
      }
    }
    if (neste.length === igjen.length) return neste
    igjen = neste
  }
  return []
}

export async function kjorData(setninger, kjor) {
  const feil = []
  for (const s of setninger) {
    try {
      await kjor(s.sql)
    } catch (e) {
      feil.push({ tabell: s.tabell, feil: e.message })
    }
  }
  return feil
}

function skrivUt(kopi, ut, filmappe, privatNokkel) {
  mkdirSync(join(ut, 'data'), { recursive: true })
  writeFileSync(join(ut, 'skjema.sql'), kopi.skjema.join('\n\n') + '\n')
  for (const t of kopi.tabeller) writeFileSync(join(ut, 'data', `${t.skjema}.${t.tabell}.json`), t.raa)
  const data = dataSetninger(kopi).map((s) => s.sql)
  writeFileSync(join(ut, 'gjenopprett.sql'),
    '-- Kjøres i SQL-editoren i et TOMT Supabase-prosjekt.\nset check_function_bodies = off;\n\n' +
    kopi.skjema.join('\n\n') + '\n\n' + data.join('\n\n') + '\n')
  let filer = 0
  for (const f of kopi.filer) {
    const kilde = join(filmappe, f.innhold + '.hmkopi')
    if (!existsSync(kilde)) continue
    const mal = join(ut, 'filer', f.botte, ...f.navn.split('/'))
    mkdirSync(dirname(mal), { recursive: true })
    writeFileSync(mal, dekrypter(readFileSync(kilde), privatNokkel))
    filer++
  }
  writeFileSync(join(ut, 'info.json'), JSON.stringify({
    ref: kopi.ref, navn: kopi.navn, tatt: kopi.tatt,
    tabeller: kopi.tabeller.map((t) => ({ tabell: `${t.skjema}.${t.tabell}`, rader: JSON.parse(t.raa).length })),
    filer,
  }, null, 2))
  return filer
}

async function tilProsjekt(kopi, ref, filmappe, privatNokkel, tving) {
  const miljo = lesMiljo()
  const tokenFor = lagTokenkilde(lagNavet(miljo), miljo.kryptonokkel)
  const token = await tokenFor(ref)
  const kjor = async (sql) => JSON.parse(await api(token, `/projects/${ref}/database/query`, { metode: 'POST', kropp: { query: sql } }))

  if (!tving) {
    const egne = kopi.tabeller.filter((t) => !['auth', 'storage', 'cron', 'supabase_migrations'].includes(t.skjema))
    for (const t of egne) {
      const finnes = await kjor(`select to_regclass('${tabellnavn(t.skjema, t.tabell).replace(/'/g, "''")}') is not null as f`)
      if (finnes[0].f && (await kjor(`select exists (select 1 from ${tabellnavn(t.skjema, t.tabell)}) as f`))[0].f) {
        throw new Error(`${t.skjema}.${t.tabell} har data i ${ref} fra før. Bruk et tomt prosjekt, eller --tving.`)
      }
    }
  }
  const skjemafeil = await kjorSkjema(kopi.skjema, kjor)
  const datafeil = await kjorData(dataSetninger(kopi), kjor)

  const nokler = JSON.parse(await api(token, `/projects/${ref}/api-keys?reveal=true`))
  const service = nokler.find((k) => k.name === 'service_role')?.api_key
  let lastet = 0
  for (const f of kopi.filer) {
    const kilde = join(filmappe, f.innhold + '.hmkopi')
    if (!existsSync(kilde) || !service) continue
    const r = await fetch(`https://${ref}.supabase.co/storage/v1/object/${encodeURIComponent(f.botte)}/${f.navn.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'POST',
      headers: { apikey: service, Authorization: 'Bearer ' + service, 'Content-Type': f.type || 'application/octet-stream', 'x-upsert': 'true' },
      body: dekrypter(readFileSync(kilde), privatNokkel),
    })
    if (r.ok) lastet++
    else datafeil.push({ tabell: `fil ${f.botte}`, feil: `HTTP ${r.status}` })
  }
  return { skjemafeil, datafeil, lastet }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { ut: { type: 'string' }, 'til-prosjekt': { type: 'string' }, tving: { type: 'boolean' } },
  })
  const fil = positionals[0]
  if (!fil || (!values.ut && !values['til-prosjekt'])) {
    console.log('Bruk: npm run kopi:gjenopprett -- <kopi.hmkopi> --ut <mappe> | --til-prosjekt <ref>')
    process.exit(1)
  }
  const mappe = kopimappe()
  const privat = JSON.parse(readFileSync(join(mappe, PRIVAT_FIL), 'utf8'))
  const privatNokkel = await lasOppPrivat(privat, await spørSkjult('Passordfrase: '))
  const kopi = apneKopi(readFileSync(resolve(fil)), privatNokkel)
  console.log(`${kopi.navn.join(', ')} (${kopi.ref}), tatt ${kopi.tatt}: ${kopi.tabeller.length} tabeller, ${kopi.filer.length} filer`)

  if (values.ut) {
    const filer = skrivUt(kopi, resolve(values.ut), join(mappe, 'filer'), privatNokkel)
    console.log(`Pakket ut til ${resolve(values.ut)} (${filer} filer). Mappa er klartekst: slett den når du er ferdig.`)
  }
  if (values['til-prosjekt']) {
    const r = await tilProsjekt(kopi, values['til-prosjekt'], join(mappe, 'filer'), privatNokkel, values.tving)
    console.log(`Lagt inn. ${r.lastet} filer lastet opp.`)
    for (const f of r.skjemafeil) console.log('  skjema:', vask(f.feil).slice(0, 160), '\n   ', f.sql.slice(0, 120))
    for (const f of r.datafeil) console.log('  data:', f.tabell, vask(f.feil).slice(0, 160))
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => {
    console.error(vask(e.message))
    process.exit(1)
  })
}

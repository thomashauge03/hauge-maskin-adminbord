// Det sikkerhetskopien og gjenopprettingen deler: oppsett, navet og
// Supabase sitt Management-API.

import { readFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDecipheriv } from 'node:crypto'

export const ROT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// Utenfor repoet og utenfor OneDrive. Kopiene inneholder kundedata og
// passord-hasher; de skal ikke synkes noe sted Thomas ikke har valgt selv.
export const STANDARD_MAPPE = 'C:/Users/thoma/Sikkerhetskopier/hauge-maskin'

export function kopimappe() {
  return resolve(process.env.HM_KOPI_MAPPE || STANDARD_MAPPE)
}

export const OFFENTLIG_FIL = 'offentlig-nokkel.pem'
export const PRIVAT_FIL = 'privat-nokkel.json'

const API = 'https://api.supabase.com/v1'
const VENT_MS = 60_000

/* Miljøet går foran fila, så testene kan peke andre steder. */
export function lesMiljo(fil = join(ROT, '.env.local')) {
  const verdier = {}
  if (existsSync(fil)) {
    for (const linje of readFileSync(fil, 'utf8').split(/\r?\n/)) {
      const t = linje.trim()
      const i = t.indexOf('=')
      if (!t || t[0] === '#' || i < 0) continue
      let v = t.slice(i + 1).trim()
      if (/^".*"$/.test(v) || /^'.*'$/.test(v)) v = v.slice(1, -1)
      verdier[t.slice(0, i).trim()] = v
    }
  }
  const hent = (n) => process.env[n] || verdier[n] || null
  return {
    navetUrl: hent('NEXT_PUBLIC_SUPABASE_URL'),
    serviceNokkel: hent('SUPABASE_SERVICE_ROLE_KEY'),
    kryptonokkel: hent('KRYPTONOKKEL'),
  }
}

/**
 * Fjerner alt som ligner en nøkkel fra tekst som skal ut av programmet.
 * Node sin fetch legger hele header-verdien i feilmeldingen når den har et
 * ugyldig tegn, og feilmeldingene her går både til konsollen og til navet.
 */
export function vask(tekst) {
  return String(tekst ?? '')
    .replace(/sbp_[A-Za-z0-9_]+/g, 'sbp_***')
    .replace(/sb_secret_[A-Za-z0-9_-]+/g, 'sb_secret_***')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, 'jwt***')
    .replace(/Bearer\s+\S+/gi, 'Bearer ***')
}

export function lagNavet(miljo) {
  const { navetUrl, serviceNokkel } = miljo
  if (!navetUrl || !serviceNokkel) {
    throw new Error('Mangler NEXT_PUBLIC_SUPABASE_URL eller SUPABASE_SERVICE_ROLE_KEY i adminbordets .env.local')
  }
  if (!/^https:\/\//.test(navetUrl)) throw new Error('Navets adresse må begynne med https://')
  const base = navetUrl.replace(/\/+$/, '') + '/rest/v1/'
  return async function navet(sti, { metode = 'GET', kropp, prefer } = {}) {
    const r = await fetch(base + sti, {
      method: metode,
      headers: {
        apikey: serviceNokkel,
        Authorization: 'Bearer ' + serviceNokkel,
        'Content-Type': 'application/json',
        ...(prefer ? { Prefer: prefer } : {}),
      },
      body: kropp === undefined ? undefined : JSON.stringify(kropp),
      signal: AbortSignal.timeout(20_000),
    })
    const tekst = await r.text()
    if (!r.ok) throw new Error(`Navet svarte HTTP ${r.status} på ${sti.split('?')[0]}: ${vask(tekst).slice(0, 200)}`)
    return tekst ? JSON.parse(tekst) : null
  }
}

/* Samme format som adminbordets src/lib/krypto.ts: v1.<iv>.<merke>.<chiffertekst>. */
function dekrypterToken(lagret, nokkelBase64) {
  const deler = String(lagret).split('.')
  if (deler.length !== 4 || deler[0] !== 'v1') throw new Error('ukjent tokenformat')
  const nokkel = Buffer.from(String(nokkelBase64), 'base64')
  if (nokkel.length !== 32) throw new Error('KRYPTONOKKEL er ikke 32 byte')
  const d = createDecipheriv('aes-256-gcm', nokkel, Buffer.from(deler[1], 'base64url'), { authTagLength: 16 })
  d.setAuthTag(Buffer.from(deler[2], 'base64url'))
  return Buffer.concat([d.update(Buffer.from(deler[3], 'base64url')), d.final()]).toString('utf8')
}

/**
 * Finner Management-tokenet for et prosjekt blant kontoene i adminbordet,
 * slik varslingskontroll/db/token.js gjør. Tokenene fornyes bare i adminbordet
 * (Thomas, 7. okt. 2026), så det er dit vi går, aldri til en fil på disken.
 */
export function lagTokenkilde(navet, kryptonokkel) {
  if (!kryptonokkel) throw new Error('Mangler KRYPTONOKKEL i adminbordets .env.local')
  let kontoar = null
  const funnet = new Map()
  return async function tokenFor(ref, kontoId) {
    if (!/^[a-z0-9]+$/.test(ref)) throw new Error(`Ugyldig prosjekt-ref «${ref}»`)
    if (funnet.has(ref)) return funnet.get(ref)
    kontoar ??= await navet('supabase_kontoar?select=id,epost,token_kryptert&order=epost')
    const kandidater = kontoar
      .filter((k) => k.token_kryptert)
      .sort((a, b) => (b.id === kontoId) - (a.id === kontoId))
    const avvist = []
    for (const k of kandidater) {
      let token
      try {
        token = dekrypterToken(k.token_kryptert, kryptonokkel)
      } catch (e) {
        avvist.push(`${k.epost}: kunne ikke dekrypteres (${e.message})`)
        continue
      }
      const r = await fetch(`${API}/projects/${ref}`, {
        headers: { Authorization: 'Bearer ' + token },
        signal: AbortSignal.timeout(20_000),
      })
      if (r.ok) {
        funnet.set(ref, token)
        return token
      }
      avvist.push(`${k.epost}: HTTP ${r.status}`)
    }
    throw new Error(
      `Ingen token i adminbordet når prosjektet ${ref}` +
        (avvist.length ? ` (${avvist.join('; ')})` : '') +
        '. Forny tokenet under Supabase-kontoer i adminbordet.',
    )
  }
}

const sov = (ms) => new Promise((r) => setTimeout(r, ms))

/** Kall mot Management-API-et, med nye forsøk når Supabase ber oss vente. */
export async function api(token, sti, { metode = 'GET', kropp } = {}) {
  for (let forsok = 1; ; forsok++) {
    let r
    try {
      r = await fetch(API + sti, {
        method: metode,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        // utf8 eksplisitt, ellers blir æøå i SQL-teksten ødelagt
        body: kropp === undefined ? undefined : Buffer.from(JSON.stringify(kropp), 'utf8'),
        signal: AbortSignal.timeout(VENT_MS),
      })
    } catch (e) {
      if (forsok < 4) {
        await sov(2000 * forsok)
        continue
      }
      throw new Error(vask(e.message))
    }
    if ((r.status === 429 || r.status >= 500) && forsok < 6) {
      const vent = Number(r.headers.get('retry-after')) * 1000 || 5000 * forsok
      await sov(Math.min(vent, 60_000))
      continue
    }
    const tekst = await r.text()
    if (!r.ok) throw new Error(`Supabase svarte HTTP ${r.status} på ${sti.replace(/\/projects\/\w+/, '/projects/…')}: ${vask(tekst).slice(0, 300)}`)
    return tekst
  }
}

/**
 * Kjører SQL skrivebeskyttet. Management-API-et kjører hele teksten i én
 * transaksjon, så «set transaction read only» først gjør at Postgres avviser
 * all skriving, også om en spørring her skulle være feil.
 */
export async function les(token, ref, sql) {
  const tekst = await api(token, `/projects/${ref}/database/query`, {
    metode: 'POST',
    kropp: { query: 'set transaction read only; ' + sql },
  })
  return JSON.parse(tekst)
}

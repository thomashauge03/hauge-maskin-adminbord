import { createHash } from 'node:crypto'

/* ═══════════════════════════════════════════════════════════
   Feil fra nettleseren i appene, slik /api/feil tar imot dem.

   Ruta er åpen: ingen innlogging, for feilen kan skje før noen er logget
   inn (det var nettopp der tilbudssystemets React-løkke satt). Derfor
   stoles det ikke på noe i kroppen som sier hvem som sender. Appen leses
   av Origin, som nettleseren setter selv, mot lista under. Et annet
   nettsted kan ikke melde feil i Hauge Maskins navn.
   ═══════════════════════════════════════════════════════════ */

export const APPER: Record<string, string> = {
  'hauge-maskin-adminbord.vercel.app': 'adminbord',
  'tilbudssystem-mal.vercel.app': 'tilbud',
  'haugemaskin-grus.vercel.app': 'grus',
  'rorlager.vercel.app': 'rorlager',
  'utleie-hauge-maskin.vercel.app': 'utleie',
  'stock-smart-pi.vercel.app': 'lager',
  'smartdok-to-pdf.vercel.app': 'smartdok',
  'hauge-maskin-kalender.vercel.app': 'kalender',
  'hauge-maskin-broyting.vercel.app': 'broyting',
  'hauge-maskin-internbelastning.vercel.app': 'okonomi',
  'masseberegner.vercel.app': 'grunnlag',
  'varslingskontroll.vercel.app': 'varsling',
  'innboks-hauge-maskin.vercel.app': 'innboks',
  'jaktcompagniet.vercel.app': 'jakt',
  'haugemaskin.vercel.app': 'hjemmeside',
  'qr-admin-fawn.vercel.app': 'qr',
  // Hovedadressen. Uten denne ble alle feil fra qr-admin stille kastet.
  'qr.techauge.no': 'qr',
  'tegningsmaler.vercel.app': 'tegningsmaler',
  'imposter-norsk.vercel.app': 'imposter',
  'investeringsoversikt.vercel.app': 'invest',
  'techauge-admin.vercel.app': 'techauge',
  'etikett.techauge.no': 'etikett',
  'etikett-mal.vercel.app': 'etikett',
  'anker-solutions.vercel.app': 'anker',
  'hauge-tilbudssystem.vercel.app': 'tilbud-gammel',
}

export function appFraOpphav(origin: string | null): string | null {
  if (!origin) return null
  try {
    const url = new URL(origin)
    if (url.protocol !== 'https:') return null
    return APPER[url.hostname] ?? null
  } catch {
    return null
  }
}

export type Klientfeil = {
  melding: string
  kilde: string | null
  stakk: string | null
  sti: string | null
}

const MAKS_KROPP = 8_000

// E-post og lange tall (telefon, kontonummer, personnummer) kan havne i en
// feilmelding. De har ingen verdi for å finne feilen, og skal ikke lagres.
export function vask(tekst: string): string {
  return tekst
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<e-post>')
    .replace(/\d{8,}/g, '<tall>')
}

function tekst(v: unknown, maks: number): string | null {
  if (typeof v !== 'string') return null
  const t = vask(v.trim()).slice(0, maks)
  return t || null
}

/** Kroppen fra snutten, eller null hvis den ikke er til å stole på. */
export function lesKropp(kropp: string): Klientfeil | null {
  if (kropp.length > MAKS_KROPP) return null
  let data: unknown
  try {
    data = JSON.parse(kropp)
  } catch {
    return null
  }
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  const melding = tekst(d.melding, 500)
  if (!melding) return null
  // Bare stien: spørrestrengen kan bære koder og lenker med nøkler i.
  const sti = tekst(typeof d.sti === 'string' ? d.sti.split(/[?#]/)[0] : null, 300)
  return { melding, kilde: tekst(d.kilde, 300), stakk: tekst(d.stakk, 4000), sti }
}

/*
 * Samme feil i samme fil er samme rad, uansett linje og kolonne: en ny
 * utrulling flytter linjene, og da skulle den samme feilen ikke telle som ny.
 * Tall i meldingen fjernes av samme grunn («index 3» og «index 4»).
 */
export type Side = 'nettleser' | 'server' | 'database'

export function fingeravtrykk(app: string, f: Pick<Klientfeil, 'melding' | 'kilde'>, side: Side = 'nettleser'): string {
  const fil = (f.kilde ?? '').replace(/:\d+:\d+$/, '').replace(/-[A-Za-z0-9_]{6,}\.js/, '.js')
  const melding = f.melding.replace(/\d+/g, '#')
  // Nettleserfeil uten side i hashen, så radene fra før 0042 fortsatt treffes.
  const grunnlag = side === 'nettleser' ? `${app}\n${melding}\n${fil}` : `${app}\n${side}\n${melding}\n${fil}`
  return createHash('sha256').update(grunnlag).digest('hex')
}

/** Nettleser og system i kortform, ikke hele User-Agent-strengen. */
export function kortNettleser(ua: string | null): string | null {
  if (!ua) return null
  const nettleser =
    /Edg\/(\d+)/.exec(ua)?.[0].replace('Edg/', 'Edge ') ??
    /(?:Chrome|CriOS)\/(\d+)/.exec(ua)?.[0].replace(/(?:Chrome|CriOS)\//, 'Chrome ') ??
    /Firefox\/(\d+)/.exec(ua)?.[0].replace('Firefox/', 'Firefox ') ??
    (/Version\/(\d+).*Safari/.exec(ua) ? `Safari ${/Version\/(\d+)/.exec(ua)![1]}` : null)
  const system = /iPhone|iPad|Android|Windows|Mac OS X|Linux/.exec(ua)?.[0].replace('Mac OS X', 'Mac') ?? null
  return [nettleser, system].filter(Boolean).join(', ').slice(0, 120) || null
}

/*
 * Fartsgrense per IP i minnet til instansen. Ikke vanntett med flere
 * instanser, men Fluid compute gjenbruker samme instans, og taket i
 * registrer_klientfeil og sammenslåingen per fingeravtrykk tar resten.
 */
const vindu = new Map<string, { start: number; antall: number }>()
export function forMange(ip: string, naa: number, grense = 30): boolean {
  const v = vindu.get(ip)
  if (!v || naa - v.start > 60_000) {
    vindu.set(ip, { start: naa, antall: 1 })
    if (vindu.size > 5_000) vindu.clear()
    return false
  }
  v.antall += 1
  return v.antall > grense
}

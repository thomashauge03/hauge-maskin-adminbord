import { randomBytes } from 'node:crypto'
import 'server-only'

/**
 * Det appene ser etter for å tvinge fram et passordbytte. Se docs/PASSORDBYTTE.md.
 *
 * Ligger i app_metadata og ikke i user_metadata: brukeren kan selv skrive
 * user_metadata med updateUser({ data }), og kunne da fjernet kravet uten å
 * bytte passordet adminbordet kjenner.
 */
export const MÅ_BYTTE_PASSORD = { ma_bytte_passord: true } as const

/**
 * Midlertidig passord som kan leses opp over telefon.
 *
 * Ingen 0/O eller 1/l/I: passordet blir nesten alltid formidlet muntlig eller
 * i en melding, og et tegn man tar feil av koster en runde til. Fire grupper på
 * fire tegn fra et alfabet på 30 gir rundt 78 bits – rikelig for noe som skal
 * byttes.
 */
export function lagPassord(): string {
  const alfabet = 'abcdefghjkmnpqrstuvwxyz23456789'
  const bytes = randomBytes(16)
  const tegn = Array.from(bytes, (b) => alfabet[b % alfabet.length])
  return [0, 4, 8, 12].map((i) => tegn.slice(i, i + 4).join('')).join('-')
}

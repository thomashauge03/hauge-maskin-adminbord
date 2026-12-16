// Krypteringen av sikkerhetskopiene.
//
// Kopien tas uten at noen sitter ved PC-en, så skriptet kan ikke spørre etter en
// passordfrase. Etter sikkerhetsgjennomgangen 07.10.2026 skal frasen heller ikke
// ligge på disken (tilbudssystemets kopiskript nekter å kjøre hvis den står i
// .env). Løsningen er en offentlig nøkkel: skriptet krypterer med den, men bare
// den private nøkkelen kan åpne kopiene, og den er låst med en frase som bare
// finnes i Thomas' passordbehandler. Den som får tak i disken, får chiffertekst
// og en låst nøkkel.
//
// Kopifil, versjon 1:
//   byte 0 til 5     «HMKOPI» i ASCII
//   byte 6           formatversjon, 1
//   byte 7 til 14    fingeravtrykk av den offentlige nøkkelen, 8 byte
//   byte 15 til 16   lengden L på den innpakkede AES-nøkkelen, big endian
//   L byte           AES-nøkkelen kryptert med RSA-OAEP (SHA-256)
//   12 byte          IV for AES-256-GCM
//   deretter         gzip av innholdet, kryptert
//   siste 16 byte    GCM-merket
// Alt før chifferteksten er tilleggsdata (AAD), så en endret byte hvor som helst
// gjør at åpningen feiler i stedet for å gi søppel.
//
// Privat nøkkel (privat-nokkel.json): PKCS8 DER kryptert med AES-256-GCM under en
// nøkkel avledet fra frasen med scrypt (N = 2^17, r = 8, p = 1, som OWASP
// anbefaler). Node sin innebygde PEM-kryptering bruker PBKDF2 med 2048 runder,
// som er for billig å gjette mot.

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
  scrypt,
  constants,
} from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'

const MAGI = Buffer.from('HMKOPI', 'ascii')
const VERSJON = 1
const IV = 12
const MERKE = 16
const OAEP = { padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }
const SCRYPT = { log2N: 17, r: 8, p: 1 }
export const MINSTE_FRASE = 12

export function fingeravtrykk(offentligPem) {
  const der = createPublicKey(offentligPem).export({ type: 'spki', format: 'der' })
  return createHash('sha256').update(der).digest().subarray(0, 8)
}

export function krypter(innhold, offentligPem) {
  const nokkel = randomBytes(32)
  const iv = randomBytes(IV)
  const innpakket = publicEncrypt({ key: offentligPem, ...OAEP }, nokkel)
  const lengde = Buffer.alloc(2)
  lengde.writeUInt16BE(innpakket.length)
  const hode = Buffer.concat([
    MAGI,
    Buffer.from([VERSJON]),
    fingeravtrykk(offentligPem),
    lengde,
    innpakket,
    iv,
  ])
  const chiffer = createCipheriv('aes-256-gcm', nokkel, iv, { authTagLength: MERKE })
  chiffer.setAAD(hode)
  const kropp = Buffer.concat([chiffer.update(gzipSync(innhold, { level: 9 })), chiffer.final()])
  return Buffer.concat([hode, kropp, chiffer.getAuthTag()])
}

/** Leser hodet uten å åpne noe. Brukes for å si hvilken nøkkel en kopi trenger. */
export function lesHode(fil) {
  if (fil.length < 17 || !fil.subarray(0, 6).equals(MAGI)) {
    throw new Error('Ikke en Hauge Maskin-sikkerhetskopi (feil filstart)')
  }
  if (fil[6] !== VERSJON) throw new Error(`Ukjent kopiformat, versjon ${fil[6]}`)
  const lengde = fil.readUInt16BE(15)
  const slutt = 17 + lengde + IV
  if (fil.length < slutt + MERKE) throw new Error('Kopien er avkuttet')
  return {
    fingeravtrykk: fil.subarray(7, 15).toString('hex'),
    innpakket: fil.subarray(17, 17 + lengde),
    iv: fil.subarray(17 + lengde, slutt),
    hode: fil.subarray(0, slutt),
    kropp: fil.subarray(slutt, fil.length - MERKE),
    merke: fil.subarray(fil.length - MERKE),
  }
}

export function dekrypter(fil, privatNokkel) {
  const h = lesHode(fil)
  const nokkel = privateDecrypt({ key: privatNokkel, ...OAEP }, h.innpakket)
  const d = createDecipheriv('aes-256-gcm', nokkel, h.iv, { authTagLength: MERKE })
  d.setAAD(h.hode)
  d.setAuthTag(h.merke)
  return gunzipSync(Buffer.concat([d.update(h.kropp), d.final()]))
}

function avled(frase, salt, { log2N, r, p }) {
  const N = 2 ** log2N
  const maxmem = 128 * r * (N + p + 2) + 1024 * 1024
  return new Promise((ok, feil) =>
    scrypt(frase.normalize('NFC'), salt, 32, { N, r, p, maxmem }, (e, k) => (e ? feil(e) : ok(k))),
  )
}

export function sjekkFrase(frase) {
  if (typeof frase !== 'string' || [...frase].length < MINSTE_FRASE) {
    return `Passordfrasen må være minst ${MINSTE_FRASE} tegn.`
  }
  return null
}

/** Nytt nøkkelpar. Den private nøkkelen kommer bare ut låst. */
export async function lagNokkelpar(frase, { bits = 4096 } = {}) {
  const feil = sjekkFrase(frase)
  if (feil) throw new Error(feil)
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: bits })
  const offentlig = publicKey.export({ type: 'spki', format: 'pem' })
  const der = privateKey.export({ type: 'pkcs8', format: 'der' })
  const salt = randomBytes(16)
  const iv = randomBytes(IV)
  const k = await avled(frase, salt, SCRYPT)
  const c = createCipheriv('aes-256-gcm', k, iv, { authTagLength: MERKE })
  const data = Buffer.concat([c.update(der), c.final()])
  const privat = {
    format: 'hm-kopi-privat-nokkel',
    versjon: 1,
    fingeravtrykk: fingeravtrykk(offentlig).toString('hex'),
    scrypt: SCRYPT,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    merke: c.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  }
  return { offentlig, privat }
}

export async function lasOppPrivat(privat, frase) {
  if (privat?.format !== 'hm-kopi-privat-nokkel' || privat.versjon !== 1) {
    throw new Error('Ukjent format på den private nøkkelen')
  }
  const { log2N, r, p } = privat.scrypt
  // Verdiene kommer fra fila. En skadet fil skal ikke kunne be om gigabyte med minne.
  if (log2N < 10 || log2N > 20 || r < 1 || r > 32 || p < 1 || p > 16) {
    throw new Error('Urimelige scrypt-verdier i den private nøkkelen')
  }
  const k = await avled(frase, Buffer.from(privat.salt, 'base64'), privat.scrypt)
  const d = createDecipheriv('aes-256-gcm', k, Buffer.from(privat.iv, 'base64'), { authTagLength: MERKE })
  d.setAuthTag(Buffer.from(privat.merke, 'base64'))
  let der
  try {
    der = Buffer.concat([d.update(Buffer.from(privat.data, 'base64')), d.final()])
  } catch {
    throw new Error('Feil passordfrase, eller den private nøkkelen er endret')
  }
  return createPrivateKey({ key: der, format: 'der', type: 'pkcs8' })
}

export function sha256(data) {
  return createHash('sha256').update(data).digest('hex')
}

// Når adminbordet skal rope om sikkerhetskopien. Kjøres med `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { vurderKopier } from './kopistatus.ts'

const naa = Date.parse('2026-12-20T12:00:00Z')
const dagerSiden = (d) => new Date(naa - d * 86_400_000).toISOString()
const kjoring = (status, d, id = 1) => ({ id, status, startet: dagerSiden(d), ferdig: dagerSiden(d), byte: 1, melding: null, prosjekter: [] })

test('ingen kjøringer betyr at kopien ikke er satt opp', () => {
  assert.equal(vurderKopier([], naa).niva, 'aldri')
})

test('bare feilede kjøringer er feil, ikke «aldri»', () => {
  assert.equal(vurderKopier([kjoring('feil', 1)], naa).niva, 'feil')
})

test('en fersk kopi er i orden', () => {
  assert.equal(vurderKopier([kjoring('ok', 3)], naa).niva, 'ok')
})

test('mer enn åtte dager gammel er for gammel, også om ingen kjøring feilet', () => {
  const v = vurderKopier([kjoring('ok', 9)], naa)
  assert.equal(v.niva, 'gammel')
  assert.match(v.tittel, /9 dager/)
})

test('en ny feil etter en god kopi vises', () => {
  assert.equal(vurderKopier([kjoring('ok', 7, 1), kjoring('feil', 0, 2)], naa).niva, 'feil')
})

test('en kjøring som har hengt i timevis regnes som feilet', () => {
  assert.equal(vurderKopier([kjoring('ok', 6, 1), kjoring('kjorer', 1, 2)], naa).niva, 'feil')
  assert.equal(vurderKopier([kjoring('ok', 6, 1), { ...kjoring('kjorer', 0, 2), startet: new Date(naa - 60_000).toISOString() }], naa).niva, 'ok')
})

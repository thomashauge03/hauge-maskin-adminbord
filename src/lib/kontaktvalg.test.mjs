// Navn og nummer til Brukere-siden. Kjøres med `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { velgKontaktinfo } from './kontaktvalg.ts'

test('navn og nummer kan komme fra hver sin kilde', () => {
  const kart = velgKontaktinfo([
    [{ epost: 'ola@hm.no', navn: 'Ola Nordmann', telefon: null }],
    [{ epost: 'OLA@hm.no ', navn: 'Ola N.', telefon: '91234567' }],
  ])
  assert.deepEqual(kart.get('ola@hm.no'), { navn: 'Ola Nordmann', telefon: '91234567' })
})

test('e-postprefikset er ikke et navn, så en senere kilde vinner', () => {
  const kart = velgKontaktinfo([
    [{ epost: 'kari@hm.no', navn: 'kari', telefon: '' }],
    [{ epost: 'kari@hm.no', navn: 'Kari Hauge', telefon: null }],
  ])
  assert.deepEqual(kart.get('kari@hm.no'), { navn: 'Kari Hauge', telefon: null })
})

test('rader uten e-post hoppes over', () => {
  const kart = velgKontaktinfo([[{ epost: null, navn: 'Per', telefon: '1' }]])
  assert.equal(kart.size, 0)
})

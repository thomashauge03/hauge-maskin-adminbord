// Søket i Brukere-lista. Kjøres med `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { passerPerson } from './personsok.ts'

const ola = { epost: 'ola.nordmann@haugemaskin.no', navn: 'Ola Nordmann', telefon: '+47 912 34 567' }
const utenNavn = { epost: 'kari@haugemaskin.no', navn: null, telefon: null }

test('tomt søk passer alle', () => {
  assert.equal(passerPerson(ola, ''), true)
  assert.equal(passerPerson(ola, '   '), true)
})

test('en del av adressen passer, uansett store og små bokstaver', () => {
  assert.equal(passerPerson(ola, 'NORDMANN@hauge'), true)
})

test('navnet passer, også med ordene i en annen rekkefølge', () => {
  assert.equal(passerPerson(ola, 'nordmann ola'), true)
  assert.equal(passerPerson(ola, 'ola per'), false)
})

test('sifre finner nummeret uten mellomrommene', () => {
  assert.equal(passerPerson(ola, '91234'), true)
  assert.equal(passerPerson(ola, '+4791234567'), true)
  assert.equal(passerPerson(utenNavn, '912'), false)
})

// Telefontastaturet setter gjerne et mellomrom etter et ord valgt fra forslagene.
test('mellomrom foran og bak teller ikke', () => {
  assert.equal(passerPerson(utenNavn, ' kari '), true)
})

test('det som ikke står noe sted, passer ikke', () => {
  assert.equal(passerPerson(utenNavn, 'per'), false)
})

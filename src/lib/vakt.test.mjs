// Vakta, det rene. Kjøres med `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DATABASER, erNede, tolkLoggRad, vindu } from './vakt.ts'
import { fingeravtrykk } from './klientfeil.ts'

test('vinduet er låst til kvarteret, femten minutter langt og to minutter bak', () => {
  const a = vindu(new Date('2026-12-16T15:00:07Z'))
  const b = vindu(new Date('2026-12-16T15:14:59Z'))
  assert.equal(a.til.toISOString(), '2026-12-16T14:58:00.000Z')
  assert.equal(a.fra.toISOString(), '2026-12-16T14:43:00.000Z')
  assert.deepEqual(a, b)
  // Neste runde begynner der denne sluttet: ingen linje telles to ganger.
  assert.equal(vindu(new Date('2026-12-16T15:15:01Z')).fra.toISOString(), a.til.toISOString())
})

test('bare 5xx og ingen svar er nede, ikke 4xx eller omdirigering', () => {
  assert.equal(erNede(null), true)
  assert.equal(erNede(503), true)
  assert.equal(erNede(404), false)
  assert.equal(erNede(307), false)
  assert.equal(erNede(200), false)
})

test('loggrader får lesbart navn og antall', () => {
  const r = tolkLoggRad({ source: 'function_logs', melding: 'resend 403', n: 4, sti: '', sti2: '/functions/v1/send' })
  assert.equal(r.feil.melding, 'Edge-funksjon: resend 403')
  assert.equal(r.feil.sti, '/functions/v1/send')
  assert.equal(r.antall, 4)
  assert.equal(tolkLoggRad({ source: 'postgres_logs', melding: '', n: 0 }).antall, 1)
})

test('alle sju databasene har et navn feilsiden godtar', () => {
  assert.equal(Object.keys(DATABASER).length, 7)
  for (const navn of Object.values(DATABASER)) assert.match(navn, /^[a-z0-9-]{2,40}$/)
})

test('nettleserfeil beholder fingeravtrykket fra før, server og database får eget', () => {
  const f = { melding: 'x', kilde: null }
  assert.equal(fingeravtrykk('grus', f), fingeravtrykk('grus', f, 'nettleser'))
  assert.notEqual(fingeravtrykk('grus', f, 'server'), fingeravtrykk('grus', f))
  assert.notEqual(fingeravtrykk('grus', f, 'server'), fingeravtrykk('grus', f, 'database'))
})

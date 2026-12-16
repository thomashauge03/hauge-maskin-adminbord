// Mottaket for feil fra appene. Kjøres med `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appFraOpphav, fingeravtrykk, forMange, kortNettleser, lesKropp } from './klientfeil.ts'

test('appen leses av opphavet, og bare kjente apper over https slipper inn', () => {
  assert.equal(appFraOpphav('https://tilbudssystem-mal.vercel.app'), 'tilbud')
  assert.equal(appFraOpphav('https://qr.techauge.no'), 'qr')
  assert.equal(appFraOpphav('https://etikett.techauge.no'), 'etikett')
  assert.equal(appFraOpphav('http://tilbudssystem-mal.vercel.app'), null)
  assert.equal(appFraOpphav('https://tilbudssystem-mal.vercel.app.ond.no'), null)
  assert.equal(appFraOpphav('https://ond.vercel.app'), null)
  assert.equal(appFraOpphav(null), null)
  assert.equal(appFraOpphav('ikke en adresse'), null)
})

test('kroppen avvises når den er for stor, ikke JSON eller uten melding', () => {
  assert.equal(lesKropp('x'.repeat(9000)), null)
  assert.equal(lesKropp('{ikke json'), null)
  assert.equal(lesKropp('{"melding":""}'), null)
  assert.equal(lesKropp('[1,2]'), null)
})

test('spørrestrengen, e-post og lange tall fjernes før lagring', () => {
  const f = lesKropp(JSON.stringify({
    melding: 'Fant ikke ola@hauge.no med telefon 91234567',
    sti: '/tilbud/12?token=hemmelig#x',
    stakk: 'at a (https://x/app.js:1:2)',
  }))
  assert.equal(f.sti, '/tilbud/12')
  assert.equal(f.melding, 'Fant ikke <e-post> med telefon <tall>')
  assert.equal(f.kilde, null)
})

test('lange felt kortes ned', () => {
  const f = lesKropp(JSON.stringify({ melding: 'm'.repeat(900), stakk: 's'.repeat(7000) }))
  assert.equal(f.melding.length, 500)
  assert.equal(f.stakk.length, 4000)
})

test('samme feil etter ny utrulling får samme fingeravtrykk', () => {
  const a = fingeravtrykk('grus', { melding: 'index 3 er utenfor', kilde: 'https://x/assets/index-AbC123xy.js:10:5' })
  const b = fingeravtrykk('grus', { melding: 'index 4 er utenfor', kilde: 'https://x/assets/index-ZZz999qq.js:11:8' })
  const c = fingeravtrykk('tilbud', { melding: 'index 3 er utenfor', kilde: 'https://x/assets/index-AbC123xy.js:10:5' })
  assert.equal(a, b)
  assert.notEqual(a, c)
  assert.match(a, /^[0-9a-f]{64}$/)
})

test('nettleseren kortes til navn, versjon og system', () => {
  assert.equal(kortNettleser('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'), 'Chrome 131, Windows')
  assert.equal(kortNettleser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'), 'Safari 18, iPhone')
  assert.equal(kortNettleser(null), null)
})

test('fartsgrensen slår inn etter 30 i minuttet per IP og nullstilles', () => {
  const t = 1_000_000
  for (let i = 0; i < 30; i++) assert.equal(forMange('1.2.3.4', t), false)
  assert.equal(forMange('1.2.3.4', t), true)
  assert.equal(forMange('5.6.7.8', t), false)
  assert.equal(forMange('1.2.3.4', t + 61_000), false)
})

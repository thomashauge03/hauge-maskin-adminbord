import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dekrypter, krypter, lagNokkelpar, lasOppPrivat, lesHode, sjekkFrase } from './krypto.mjs'
import { dataSetninger, kjorSkjema, raaRader } from './gjenopprett.mjs'
import { grupper } from './katalog.mjs'
import { vask } from './felles.mjs'

const FRASE = 'en lang nok frase for test'
const par = await lagNokkelpar(FRASE, { bits: 2048 })
const privat = await lasOppPrivat(par.privat, FRASE)

test('kryptert kopi kommer tilbake byte for byte', () => {
  const data = Buffer.from('æøå ' + 'x'.repeat(10000))
  const fil = krypter(data, par.offentlig)
  assert.ok(!fil.includes(Buffer.from('æøå')), 'klartekst skal ikke synes i fila')
  assert.deepEqual(dekrypter(fil, privat), data)
})

test('en endret byte gjør at åpningen feiler', () => {
  const fil = krypter(Buffer.from('hemmelig'), par.offentlig)
  for (const plass of [10, fil.length - 30, fil.length - 1]) {
    const kopi = Buffer.from(fil)
    kopi[plass] ^= 1
    assert.throws(() => dekrypter(kopi, privat))
  }
})

test('feil passordfrase gir en forståelig feil', async () => {
  await assert.rejects(lasOppPrivat(par.privat, 'feil frase, men lang nok'), /Feil passordfrase/)
})

test('den private nøkkelen ligger ikke i klartekst', () => {
  const tekst = JSON.stringify(par.privat)
  assert.ok(!tekst.includes('PRIVATE KEY'))
  assert.equal(lesHode(krypter(Buffer.from('a'), par.offentlig)).fingeravtrykk, par.privat.fingeravtrykk)
})

test('for kort frase avvises', () => {
  assert.ok(sjekkFrase('kort'))
  assert.equal(sjekkFrase('akkurat tolv'), null)
})

test('radene hentes ut som rå tekst, så store tall ikke rundes av', () => {
  const tekst = '{"format":"hm-sikkerhetskopi","skjema":["create table a ();"],"tabeller":[' +
    '{"skjema":"public","tabell":"a","kolonner":[{"navn":"rader","type":"jsonb"}],"rader":[{"rader":[1,2],"n":12345678901234567890.123456789}]},' +
    '{"skjema":"public","tabell":"b","kolonner":[],"rader":[{"t":"\\"rader\\":[ ] }"}]}]}'
  const raa = raaRader(tekst)
  assert.equal(raa.length, 2)
  assert.equal(raa[0], '[{"rader":[1,2],"n":12345678901234567890.123456789}]')
  assert.equal(raa[1], '[{"t":"\\"rader\\":[ ] }"}]')
})

test('innsettingen slår av triggere, hopper over genererte kolonner og storage.objects', () => {
  const kopi = {
    sekvenser: [{ skjema: 'public', navn: 'a_id_seq', verdi: '42' }],
    tabeller: [
      { skjema: 'public', tabell: 'a', raa: '[{"id":1,"sum":2}]', kolonner: [
        { navn: 'id', identitet: 'a', generert: false }, { navn: 'sum', identitet: '', generert: true }] },
      { skjema: 'storage', tabell: 'objects', raa: '[{"id":1}]', kolonner: [{ navn: 'id', identitet: '', generert: false }] },
      { skjema: 'auth', tabell: 'users', raa: '[{"id":1}]', kolonner: [{ navn: 'id', identitet: '', generert: false }] },
    ],
  }
  const s = dataSetninger(kopi)
  assert.equal(s.length, 3)
  assert.match(s[0].sql, /session_replication_role = replica/)
  assert.match(s[0].sql, /overriding system value/)
  assert.match(s[0].sql, /\("id"\) overriding/)
  assert.match(s[1].sql, /on conflict do nothing/)
  assert.match(s[2].sql, /setval\('"public"\."a_id_seq"', 42, true\)/)
})

test('skjemaet kjøres i runder til avhengighetene går opp', async () => {
  const laget = new Set()
  const kjor = async (sql) => {
    if (sql.includes('visning') && !laget.has('funksjon')) throw new Error('function does not exist')
    if (sql.includes('dobbel') && laget.has('dobbel')) throw new Error('relation already exists')
    laget.add(sql.includes('visning') ? 'visning' : sql.includes('funksjon') ? 'funksjon' : 'dobbel')
  }
  const feil = await kjorSkjema(['visning', 'funksjon', 'dobbel', 'dobbel', 'umulig ingen'], async (sql) => {
    if (sql.includes('umulig')) throw new Error('syntax error')
    return kjor(sql)
  })
  assert.deepEqual(feil.map((f) => f.sql), ['umulig ingen'])
  assert.ok(laget.has('visning'))
})

test('tabellene deles i grupper under grensene, store hentes for seg', () => {
  const t = (n, s) => ({ skjema: 'p', tabell: n, storrelse: s })
  const { grupper: g, store } = grupper([t('a', 3e6), t('b', 2e6), t('c', 1e3), t('d', 9e6)], { maksByte: 4e6, stor: 8e6 })
  assert.deepEqual(g.map((x) => x.map((y) => y.tabell)), [['a'], ['b', 'c']])
  assert.deepEqual(store.map((x) => x.tabell), ['d'])
})

test('nøkler vaskes bort fra feilmeldinger', () => {
  const ut = vask('feil med sbp_abc123 og Bearer xyz og eyJhbGciOi.eyJzdWIi.c2lnbmF0dXJl')
  assert.doesNotMatch(ut, /abc123|xyz|c2lnbmF0dXJl/)
})

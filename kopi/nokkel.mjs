// Lager nøkkelparet sikkerhetskopiene krypteres med. Kjøres én gang:
//
//   npm run kopi:nokkel
//
// Du blir bedt om en passordfrase to ganger (det du skriver vises ikke). Den
// låser den private nøkkelen, og uten den kan ingen åpne kopiene, heller ikke
// du. Legg den i passordbehandleren. Den lagres ikke noe sted på PC-en.
//
// Den offentlige nøkkelen og den låste private nøkkelen havner i kopimappa.
// Ta gjerne en kopi av privat-nokkel.json et annet sted også (minnepinne,
// passordbehandleren): ryker disken, trengs den for å åpne en kopi tatt ut fra
// en annen maskin.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { kopimappe, OFFENTLIG_FIL, PRIVAT_FIL } from './felles.mjs'
import { dekrypter, krypter, lagNokkelpar, lasOppPrivat, sjekkFrase } from './krypto.mjs'
import { spørSkjult } from './sporsmal.mjs'

const mappe = kopimappe()
mkdirSync(mappe, { recursive: true })
const offentligSti = join(mappe, OFFENTLIG_FIL)
const privatSti = join(mappe, PRIVAT_FIL)

if (existsSync(offentligSti) && !process.argv.includes('--ny')) {
  console.log(`Nøkkelen finnes alt i ${mappe}.`)
  console.log('Vil du lage en ny, kjør med --ny. De gamle kopiene trenger fortsatt den gamle nøkkelen.')
  process.exit(0)
}

const frase = await spørSkjult('Velg en passordfrase (minst 12 tegn): ')
const feil = sjekkFrase(frase)
if (feil) {
  console.error(feil)
  process.exit(1)
}
if ((await spørSkjult('Skriv den en gang til: ')) !== frase) {
  console.error('De to var ikke like. Ingenting er lagret.')
  process.exit(1)
}

console.log('Lager nøkkelen ...')
const { offentlig, privat } = await lagNokkelpar(frase)

// Prøver hele veien før noe lagres: krypter med den offentlige, åpne med den låste private.
const prove = Buffer.from('prøve ' + Date.now())
const apnet = dekrypter(krypter(prove, offentlig), await lasOppPrivat(privat, frase))
if (!apnet.equals(prove)) throw new Error('Nøkkelparet virket ikke. Ingenting er lagret.')

if (process.argv.includes('--ny') && existsSync(offentligSti)) {
  const stempel = new Date().toISOString().slice(0, 10)
  for (const f of [OFFENTLIG_FIL, PRIVAT_FIL]) {
    const gammel = join(mappe, f)
    if (existsSync(gammel)) writeFileSync(join(mappe, `gammel-${stempel}-${f}`), readFileSync(gammel))
  }
}
writeFileSync(privatSti, JSON.stringify(privat, null, 2))
writeFileSync(offentligSti, offentlig)
console.log(`Ferdig. Nøkkelen ligger i ${mappe}.`)
console.log('Husk å legge passordfrasen i passordbehandleren.')

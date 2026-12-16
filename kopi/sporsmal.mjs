// Spør etter en passordfrase uten å vise det som skrives.
//
// Frasen kan også komme fra SIKKERHETSKOPI_PASSFRASE i miljøet, for en økt der
// den er satt for hånd. Den skal aldri stå i en fil.

export function spørSkjult(tekst) {
  if (process.env.SIKKERHETSKOPI_PASSFRASE) return Promise.resolve(process.env.SIKKERHETSKOPI_PASSFRASE)
  if (!process.stdin.isTTY) {
    return Promise.reject(new Error('Trenger passordfrasen, men ingen terminal å spørre i. Sett SIKKERHETSKOPI_PASSFRASE i økta.'))
  }
  return new Promise((ok, feil) => {
    process.stdout.write(tekst)
    const inn = process.stdin
    inn.setRawMode(true)
    inn.resume()
    inn.setEncoding('utf8')
    let svar = ''
    const ferdig = (f, verdi) => {
      inn.setRawMode(false)
      inn.pause()
      inn.removeListener('data', les)
      process.stdout.write('\n')
      f(verdi)
    }
    function les(biter) {
      for (const tegn of biter) {
        if (tegn === '\r' || tegn === '\n') return ferdig(ok, svar)
        if (tegn === '\u0003') return ferdig(feil, new Error('Avbrutt'))
        if (tegn === '\u0008' || tegn === '\u007f') svar = [...svar].slice(0, -1).join('')
        else svar += tegn
      }
    }
    inn.on('data', les)
  })
}

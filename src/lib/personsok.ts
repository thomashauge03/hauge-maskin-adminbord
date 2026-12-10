/**
 * Om en person passer søket i Brukere-lista.
 *
 * Hvert ord i søket må stå i navnet eller e-posten, så «tommy hauge» finner
 * Tommy Hauge uansett hvilken av adressene han har. Et ord som bare er
 * sifre, sjekkes også mot nummeret uten mellomrom – folk skriver «912» og
 * nummeret er lagret som «+47 912 34 567».
 *
 * Store og små bokstaver teller ikke, og heller ikke mellomrom foran og
 * bak: telefontastaturet setter gjerne et mellomrom etter et ord valgt fra
 * forslagene, og da ville ingen passet. Tomt søk passer alle.
 */
export function passerPerson(
  person: { epost: string; navn: string | null; telefon: string | null },
  søk: string,
): boolean {
  const ord = søk.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (ord.length === 0) return true
  const tekst = `${person.navn ?? ''} ${person.epost}`.toLowerCase()
  const sifre = (person.telefon ?? '').replace(/\D/g, '')
  return ord.every((o) => tekst.includes(o) || (/^\+?\d+$/.test(o) && sifre.includes(o.replace('+', ''))))
}

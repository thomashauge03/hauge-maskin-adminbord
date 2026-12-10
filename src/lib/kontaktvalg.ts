/* Den rene delen av kontaktoppslaget, skilt ut så den kan testes uten
   databasen. Se src/lib/kontaktinfo.ts. */

export type Kontaktinfo = { navn: string | null; telefon: string | null }

/** Rader fra én kilde. Kildene gis i prioritert rekkefølge. */
export type Kontaktkilde = {
  epost: string | null
  navn: string | null
  telefon: string | null
}[]

/**
 * Første brukbare navn og første brukbare nummer per e-post, hver for seg.
 *
 * Feltene velges uavhengig: personer har navnet men sjelden nummeret, og
 * brøytesystemet har nummeret. Å ta hele raden fra den første kilden ville
 * gitt navn uten nummer for nesten alle.
 *
 * Et «navn» som er e-posten, eller delen før @, er ikke et navn. Adminbordet
 * fylte selv inn den delen da det opprettet personer uten å kjenne navnet,
 * og den ville ellers slått et ekte navn fra en kilde lenger ned.
 */
export function velgKontaktinfo(kilder: Kontaktkilde[]): Map<string, Kontaktinfo> {
  const ut = new Map<string, Kontaktinfo>()
  for (const kilde of kilder) {
    for (const rad of kilde) {
      const epost = rad.epost?.trim().toLowerCase()
      if (!epost) continue
      const før = ut.get(epost) ?? { navn: null, telefon: null }
      const navn = rad.navn?.trim()
      const telefon = rad.telefon?.trim()
      ut.set(epost, {
        navn: før.navn ?? (navn && !erEpostnavn(navn, epost) ? navn : null),
        telefon: før.telefon ?? (telefon || null),
      })
    }
  }
  return ut
}

function erEpostnavn(navn: string, epost: string): boolean {
  const n = navn.toLowerCase()
  return n.includes('@') || n === epost.split('@')[0]
}

/* ═══════════════════════════════════════════════════════════
   Hva adminbordet skal si om sikkerhetskopiene.

   Kopien tas på Thomas' PC (kopi/sikkerhetskopi.mjs), ikke på Vercel:
   Vercel kan ikke skrive til en disk hjemme. Derfor er det ingen knapp
   her. Det adminbordet kan gjøre, er å legge merke til at kvitteringen
   uteblir. En PC som står av i ferien, et utløpt token eller en full
   disk viser seg alle som «ingen ny kopi», og det er det som må fram.
   ═══════════════════════════════════════════════════════════ */

export type Kopikjoring = {
  id: number
  startet: string
  ferdig: string | null
  status: 'kjorer' | 'ok' | 'delvis' | 'feil'
  byte: number | null
  melding: string | null
  prosjekter: Array<{
    ref: string
    navn: string
    tabeller?: number
    rader?: number
    filer?: number
    byte?: number
    feil?: string
  }>
}

export type Kopivurdering = {
  niva: 'ok' | 'gammel' | 'feil' | 'aldri'
  tittel: string
  sisteOk: Kopikjoring | null
}

const DAG = 86_400_000
// Planen er ukentlig. Ett døgn ekstra gir rom for en PC som ble slått på
// litt senere enn vanlig, før det blir rødt.
export const MAKS_ALDER_DAGER = 8
// En kjøring tar et par minutter. Står den som «kjorer» etter dette, ble den
// stoppet uten å melde fra (PC-en slått av, prosessen drept).
const HENGT_MS = 2 * 60 * 60 * 1000

export function faktiskStatus(k: Kopikjoring, naa: number): Kopikjoring['status'] {
  if (k.status === 'kjorer' && naa - new Date(k.startet).getTime() > HENGT_MS) return 'feil'
  return k.status
}

export function vurderKopier(kjoringer: Kopikjoring[], naa: number): Kopivurdering {
  const sortert = [...kjoringer].sort((a, b) => b.startet.localeCompare(a.startet))
  const sisteOk = sortert.find((k) => k.status === 'ok' || k.status === 'delvis') ?? null
  const siste = sortert[0]

  if (!sisteOk) {
    return {
      niva: siste ? 'feil' : 'aldri',
      tittel: siste ? 'Ingen sikkerhetskopi er tatt ennå' : 'Sikkerhetskopien er ikke satt opp',
      sisteOk: null,
    }
  }
  const alder = (naa - new Date(sisteOk.ferdig ?? sisteOk.startet).getTime()) / DAG
  if (alder > MAKS_ALDER_DAGER) {
    return { niva: 'gammel', tittel: `Siste sikkerhetskopi er ${Math.floor(alder)} dager gammel`, sisteOk }
  }
  if (siste && faktiskStatus(siste, naa) === 'feil') {
    return { niva: 'feil', tittel: 'Siste sikkerhetskopi feilet', sisteOk }
  }
  if (sisteOk.status === 'delvis') {
    return { niva: 'feil', tittel: 'Siste sikkerhetskopi manglet noen prosjekter', sisteOk }
  }
  return { niva: 'ok', tittel: 'Sikkerhetskopien er i orden', sisteOk }
}

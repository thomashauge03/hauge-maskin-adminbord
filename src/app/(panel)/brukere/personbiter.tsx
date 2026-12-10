import type { MerkeType } from '@/components/ui'
import type { CelleVisning, PersonVisning, SystemVisning } from './visning'

/**
 * Om personen kommer inn i systemet, eller hadde gjort det uten en sperre.
 *
 * Nøytralt merke er «ingen tilgang», «kun konto», «annen kunde» og «konto,
 * vet ikke om den gir tilgang». Ingen av dem er tilgang vi kan stå for, så de
 * står ikke blant brikkene – men panelet viser dem.
 */
export function harTilgangI(celle: CelleVisning | undefined): boolean {
  return celle !== undefined && celle.merke.merke !== 'nøytral'
}

const prikk: Record<MerkeType, string> = {
  grønn: 'bg-hm-green',
  gul: 'bg-hm-amber',
  rød: 'bg-hm-red',
  svart: 'bg-[var(--blekk)]',
  nøytral: 'bg-[var(--kant-sterk)]',
}

/** Systemet og rollen, som én brikke. Fargen gjentar det teksten sier. */
export function Tilgangsbrikke({
  system,
  celle,
}: {
  system: SystemVisning
  celle: CelleVisning
}) {
  return (
    <span
      title={celle.merke.forklaring}
      className="inline-flex max-w-full items-center gap-1.5 border border-[var(--kant)] bg-[var(--flate)] px-1.5 py-0.5 text-[11px] leading-tight"
    >
      <span aria-hidden="true" className={`size-2 shrink-0 ${prikk[celle.merke.merke]}`} />
      <span className="truncate font-semibold">{system.navn}</span>
      <span className="truncate text-[var(--blekk-svak)]">{celle.merke.tekst.toLowerCase()}</span>
    </span>
  )
}

export function Initialer({
  person,
  stor = false,
}: {
  person: Pick<PersonVisning, 'navn' | 'epost'>
  stor?: boolean
}) {
  const ord = (person.navn ?? '').trim().split(/\s+/).filter(Boolean)
  const tegn =
    ord.length >= 2
      ? `${ord[0][0]}${ord[ord.length - 1][0]}`
      : (ord[0] ?? person.epost).slice(0, 2)

  return (
    <span
      aria-hidden="true"
      className={`hm-display flex shrink-0 items-center justify-center border-2 border-[var(--kant-sterk)] bg-[var(--flate-2)] uppercase ${stor ? 'size-14 text-xl' : 'size-10 text-sm'}`}
    >
      {tegn}
    </span>
  )
}

'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import {
  FELT,
  FELT_KODE,
  KNAPP_FARLIG,
  KNAPP_LITEN,
  KNAPP_PRIMÆR,
  Merke,
  Snurr,
} from '@/components/ui'
import { telefonLenke, visSiden, visTelefon } from '@/lib/format'
import { startrolle } from '@/lib/rollefunn'
import { tilgangsmerke } from '@/lib/tilgangsmerke'
import {
  settFellesPassord,
  settPassordISystem,
  settSperret,
  slettBrukerISystem,
} from './actions'
import { Initialer, harTilgangI } from './personbiter'
import { giTilgangTilSystem, taBortTilgangFraSystem, type CelleTilstand } from './tilgang-actions'
import type { CelleVisning, PersonVisning, SystemVisning } from './visning'

type Handling = (forrige: CelleTilstand, data: FormData) => Promise<CelleTilstand>

/**
 * Alt om én person, i alle systemene, på ett sted.
 *
 * Erstatter to ting som lå langt fra hverandre: en celle i matrisen som
 * utvidet seg til et skjema midt i tabellen, og et kort per system nederst på
 * siden med passord, sperring og sletting. For å fjerne en person helt måtte
 * man altså fram og tilbake mellom dem, og cellen dyttet hele tabellen ut av
 * stilling når den åpnet seg.
 *
 * Panelet lukkes ikke når en handling er ferdig. Serveren henter lista på nytt,
 * og panelet viser den nye tilstanden – det er bekreftelsen på at det virket.
 */
export function PersonPanel({
  person,
  systemer,
  erEier,
  naa,
  fokusSystem,
  lukk,
}: {
  person: PersonVisning
  systemer: SystemVisning[]
  erEier: boolean
  naa: number
  fokusSystem: string | null
  lukk: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)

  /* Åpner systemets felt og ruller dit. Brukes både når panelet åpnes fra et
     bestemt system og når man trykker på en flis i oversikten. */
  const visSystem = (id: string) => {
    const felt = dialog.current?.querySelector<HTMLDetailsElement>(`[data-system="${id}"]`)
    if (!felt) return
    felt.open = true
    felt.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  useEffect(() => {
    const d = dialog.current
    if (!d) return
    if (!d.open) d.showModal()
    if (fokusSystem) {
      const felt = d.querySelector<HTMLDetailsElement>(`[data-system="${fokusSystem}"]`)
      if (felt) {
        felt.open = true
        felt.scrollIntoView({ block: 'start' })
      }
    }
  }, [fokusSystem])

  const medTilgang = systemer.filter((s) => harTilgangI(person.celler[s.id]))
  const utenTilgang = systemer.filter((s) => !harTilgangI(person.celler[s.id]))

  return (
    <dialog
      ref={dialog}
      onClose={lukk}
      // Trykk på mørket rundt lukker, som man venter av et panel. Trykk inni
      // treffer et barn, aldri selve dialogen.
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close()
      }}
      aria-labelledby="personpanel-tittel"
      // Skuff fra høyre på PC, så lista står synlig bak og neste person er ett
      // trykk unna. Midt på skjermen dekket panelet nettopp den.
      className="hm-panel m-0 h-dvh max-h-none w-full max-w-none bg-[var(--flate-opp)] p-0 text-[var(--blekk)] md:ml-auto md:w-[40rem] md:border-l-2 md:border-[var(--kant-sterk)]"
    >
      <div className="sticky top-0 z-10 border-b-2 border-[var(--kant)] bg-[var(--flate-opp)] px-4 py-3">
        <div className="flex items-start gap-3">
          <Initialer person={person} stor />
          <div className="min-w-0 flex-1">
            <h2 id="personpanel-tittel" className="hm-display text-xl break-words">
              {person.navn ?? person.epost}
            </h2>
            <p className="text-xs text-[var(--blekk-svak)]">
              Tilgang i {person.antallMedTilgang} av {systemer.length} systemer ·{' '}
              {person.sistInnlogget
                ? `sist inne ${visSiden(person.sistInnlogget, naa)}`
                : 'aldri logget inn'}
            </p>
          </div>
          <button type="button" onClick={() => dialog.current?.close()} className={KNAPP_LITEN}>
            Lukk
          </button>
        </div>
      </div>

      <dl className="grid gap-x-4 gap-y-2 border-b-2 border-[var(--kant)] px-4 py-3 text-sm sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="text-xs font-bold tracking-widest text-[var(--blekk-svak)] uppercase">E-post</dt>
          <dd className="truncate">
            <a href={`mailto:${person.epost}`} className="underline underline-offset-2">
              {person.epost}
            </a>
          </dd>
        </div>
        <div>
          <dt className="text-xs font-bold tracking-widest text-[var(--blekk-svak)] uppercase">Mobil</dt>
          <dd>
            {person.telefon ? (
              <a href={telefonLenke(person.telefon)} className="hm-tall underline underline-offset-2">
                {visTelefon(person.telefon)}
              </a>
            ) : (
              <span
                className="text-[var(--blekk-svak)]"
                title="Hentes fra adminbordets personer, Kalender og Brøytesystemet."
              >
                Ikke registrert
              </span>
            )}
          </dd>
        </div>
      </dl>

      <section aria-labelledby="tilgang-tittel" className="border-b-2 border-[var(--kant)] px-4 py-3">
        <h3 id="tilgang-tittel" className="mb-2 text-sm font-bold">
          Har tilgang til
        </h3>
        {medTilgang.length === 0 ? (
          <p className="text-sm text-[var(--blekk-svak)]">Ingen systemer.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {medTilgang.map((s) => {
              const celle = person.celler[s.id]
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => visSystem(s.id)}
                    title={celle.merke.forklaring}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 border-2 border-[var(--kant)] px-3 py-2 text-left hover:border-[var(--kant-sterk)]"
                  >
                    <span className="min-w-0 truncate text-sm font-semibold">{s.navn}</span>
                    <Merke type={celle.merke.merke}>{celle.merke.tekst}</Merke>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {utenTilgang.length > 0 && (
          <p className="mt-2 text-xs text-[var(--blekk-svak)]">
            Ikke i: {utenTilgang.map((s) => s.navn).join(', ')}
          </p>
        )}
      </section>

      {erEier && <FellesPassord person={person} systemer={systemer} />}

      <div className="px-4 pt-3 pb-1">
        <h3 className="text-sm font-bold">
          {erEier ? 'Endre per system' : 'Detaljer per system'}
        </h3>
      </div>
      <ul>
        {[...medTilgang, ...utenTilgang].map((s) => (
          <SystemRad
            key={s.id}
            epost={person.epost}
            navn={person.navn}
            system={s}
            celle={person.celler[s.id]}
            erEier={erEier}
            naa={naa}
          />
        ))}
      </ul>
    </dialog>
  )
}

/**
 * Ett midlertidig passord i alle innloggingene personen har.
 *
 * Står øverst fordi det er det man gjør når noen er ny eller har glemt
 * passordet: å gå gjennom ni systemer og sette det samme i hvert var nettopp
 * det dette erstatter. Per-system-knappen «Nytt passord» lenger ned finnes
 * fortsatt for det sjeldne tilfellet der bare én app skal røres.
 */
function FellesPassord({
  person,
  systemer,
}: {
  person: PersonVisning
  systemer: SystemVisning[]
}) {
  const [tilstand, handling, setter] = useActionState(settFellesPassord, {})
  const [bekrefter, settBekrefter] = useState(false)
  const [passord, settPassord] = useState('')

  const medKonto = systemer.filter((s) => {
    const c = person.celler[s.id]
    return c?.harKonto && c.authId && !c.annenKundesKonto
  })
  const innlogginger = new Map<string, string[]>()
  for (const s of medKonto) {
    innlogginger.set(s.innlogging, [...(innlogginger.get(s.innlogging) ?? []), s.navn])
  }
  const kontoer = medKonto.map((s) => ({ systemId: s.id, brukerId: person.celler[s.id].authId }))

  if (medKonto.length === 0) return null

  return (
    <section
      aria-labelledby="felles-passord-tittel"
      aria-busy={setter}
      className="space-y-2 border-b-2 border-[var(--kant)] px-4 py-3"
    >
      <h3 id="felles-passord-tittel" className="text-sm font-bold">
        Midlertidig passord i alle systemene
      </h3>
      <p className="text-xs text-[var(--blekk-svak)]">
        Setter samme passord i {innlogginger.size}{' '}
        {innlogginger.size === 1 ? 'innlogging' : 'innlogginger'}:{' '}
        {[...innlogginger.values()].map((n) => n.join(' + ')).join(' · ')}. Personen må lage
        sitt eget passord første gang hen logger inn i hver app.
      </p>

      <form
        action={(data) => {
          settBekrefter(false)
          handling(data)
        }}
        className="flex flex-wrap items-end gap-2"
      >
        <input type="hidden" name="epost" value={person.epost} />
        <input type="hidden" name="kontoer" value={JSON.stringify(kontoer)} />
        <label className="min-w-48 flex-1">
          <span className="mb-1 block text-xs font-semibold">Passord (tomt = lag et for meg)</span>
          <input
            name="passord"
            type="text"
            value={passord}
            onChange={(e) => settPassord(e.target.value)}
            autoComplete="off"
            minLength={8}
            disabled={setter}
            className={`${FELT_KODE} py-1.5`}
          />
        </label>
        {bekrefter ? (
          <>
            <button type="submit" disabled={setter} className={KNAPP_FARLIG}>
              Ja, sett i alle {innlogginger.size}
            </button>
            <button type="button" onClick={() => settBekrefter(false)} className={KNAPP_LITEN}>
              Avbryt
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => settBekrefter(true)}
            disabled={setter}
            className={KNAPP_PRIMÆR}
          >
            {setter ? (
              <>
                <Snurr /> Setter …
              </>
            ) : (
              'Sett i alle'
            )}
          </button>
        )}
      </form>
      {bekrefter && (
        <p className="text-xs">
          Passordet personen bruker i dag slutter å virke i alle disse systemene.
        </p>
      )}

      {tilstand.feil && (
        <p role="alert" className="border-l-4 border-hm-red bg-hm-red/10 p-2 text-sm font-semibold text-hm-red-ink">
          {tilstand.feil}
        </p>
      )}
      {tilstand.ok && (
        <div role="status" className="space-y-1 border-l-4 border-hm-green bg-hm-green/10 p-2 text-sm">
          <p>{tilstand.ok}</p>
          {tilstand.passord && (
            <p>
              Passord: <code className="select-all font-mono font-bold">{tilstand.passord}</code>
            </p>
          )}
        </div>
      )}
      {tilstand.resultater?.some((r) => !r.ok) && (
        <ul className="space-y-1 text-xs">
          {tilstand.resultater.map((r) => (
            <li key={r.systemer} className={r.ok ? '' : 'font-semibold text-hm-red-ink'}>
              {r.ok ? '✓' : '✗'} {r.systemer}
              {r.melding ? ` – ${r.melding}` : ''}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function SystemRad({
  epost,
  navn,
  system,
  celle,
  erEier,
  naa,
}: {
  epost: string
  navn: string | null
  system: SystemVisning
  celle: CelleVisning | undefined
  erEier: boolean
  naa: number
}) {
  const merke =
    celle?.merke ??
    tilgangsmerke(undefined, { systemNavn: system.navn, harOppsett: true })

  /* Siste handling som svarte, eier meldingen. Raden har fem knapper, og fem
     meldinger ved siden av hverandre er ingen melding. */
  const [melding, settMelding] = useState<CelleTilstand | null>(null)
  const [bekreft, settBekreft] = useState<'fjern' | 'slett' | null>(null)
  const [passordÅpent, settPassordÅpent] = useState(false)

  const kjør = (handling: Handling) => async (forrige: CelleTilstand, data: FormData) => {
    const svar = await handling(forrige, data)
    settMelding(svar)
    if (svar.ok) {
      settBekreft(null)
      settPassordÅpent(false)
    }
    return svar
  }

  const [, gi, gir] = useActionState(kjør(giTilgangTilSystem), {})
  const [, fjern, fjerner] = useActionState(kjør(taBortTilgangFraSystem), {})
  const [, sperr, sperrer] = useActionState(kjør(settSperret), {})
  const [, slett, sletter] = useActionState(kjør(slettBrukerISystem), {})
  const [, passord, setterPassord] = useActionState(kjør(settPassordISystem), {})
  const opptatt = gir || fjerner || sperrer || sletter || setterPassord

  const nåværende = celle?.rolle ?? null
  const [valgt, settValgt] = useState(() => startrolle(system.roller, nåværende) ?? '')

  // Personens egen rolle står i listen også når systemet ikke lenger har den.
  // Ellers ville listen vist en annen rolle enn den personen faktisk har.
  const valg = [
    ...system.roller,
    ...(nåværende && !system.roller.some((r) => r.verdi === nåværende)
      ? [{ verdi: nåværende, etikett: nåværende, beskrivelse: 'Rollen personen har nå. Systemet oppgir den ikke lenger som gyldig.', ny: false, erStandard: false, iBruk: null }]
      : []),
  ]
  const valgtRolle = valg.find((r) => r.verdi === valgt)

  const harTilgang = celle?.harTilgang ?? false
  const deaktivert = celle?.deaktivert ?? false
  const uendret = harTilgang && !deaktivert && valgt === (nåværende ?? '')
  const kanEndreTilgang = system.skrivbarVei !== null && !celle?.annenKundesKonto
  const kanEndreKonto = Boolean(celle?.harKonto && celle.authId && !celle.annenKundesKonto)
  const felles = (
    <>
      <input type="hidden" name="systemId" value={system.id} />
      <input type="hidden" name="epost" value={epost} />
    </>
  )

  return (
    <li className="border-t border-[var(--kant)]">
      {/* Lukket som standard. Tolv åpne skjemaer under hverandre var en vegg å
          rulle gjennom for å finne det ene systemet man kom for. */}
      <details data-system={system.id} aria-busy={opptatt} className="group scroll-mt-28">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-2 hover:bg-[var(--flate-2)] [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="text-[var(--blekk-svak)] transition-transform group-open:rotate-90">
              ›
            </span>
            <span className="truncate text-sm font-bold">{system.navn}</span>
          </span>
          {merke.tekst === '–' ? (
            <span className="text-xs text-[var(--blekk-svak)]">ingen tilgang</span>
          ) : (
            <Merke type={merke.merke}>{merke.tekst}</Merke>
          )}
        </summary>
        {/* Fast høyde, så raden ikke hopper når den begynner å jobbe. */}
        <div className={opptatt ? 'hm-fremdrift' : 'h-[3px]'} aria-hidden="true" />

      <div className="space-y-3 px-4 pt-1 pb-4">
        <p className="text-xs text-[var(--blekk-svak)]">
          {merke.forklaring}
          {celle?.harKonto && celle.sistInnlogget
            ? ` Sist inne ${visSiden(celle.sistInnlogget, naa)}.`
            : ''}
        </p>

        {erEier && (
          <>
            {/* ── Tilgang og rolle ── */}
            {!kanEndreTilgang ? (
              celle?.annenKundesKonto ? (
                <p className="border-l-4 border-[var(--kant)] pl-3 text-xs text-[var(--blekk-svak)]">
                  Kontoen hører til en annen kunde i den delte basen. Tilgang, sperring
                  og sletting er deres å gjøre.
                </p>
              ) : (
                // Begrunnelsen er notatet fra tilgangsoppsettet, ofte et helt
                // avsnitt. Åpent sto det som en tekstvegg i hver person.
                <details className="border-l-4 border-[var(--kant)] pl-3 text-xs text-[var(--blekk-svak)]">
                  <summary className="cursor-pointer pointer-coarse:min-h-11">
                    Tilgang kan ikke endres herfra. Hvorfor?
                  </summary>
                  <p className="mt-1 whitespace-pre-line">{system.hvorforLaast}</p>
                </details>
              )
            ) : null}

            {kanEndreTilgang && celle && celle.andreVeier.length > 0 && (
              <p className="border-l-4 border-hm-amber pl-3 text-xs">
                Har også tilgang som {celle.andreVeier.join(' og ')}. Det styres ikke
                herfra, og endringene under rører det ikke.
              </p>
            )}

            {!kanEndreTilgang ? null : bekreft === 'fjern' ? (
              <form action={fjern} className="flex flex-wrap items-center gap-2 border-2 border-hm-red p-2">
                {felles}
                <span className="text-sm">
                  Ta bort tilgangen i <strong>{system.navn}</strong>?
                </span>
                <button type="submit" disabled={opptatt} className={KNAPP_FARLIG}>
                  {fjerner ? <><Snurr /> Fjerner …</> : 'Ja, ta bort'}
                </button>
                <button type="button" onClick={() => settBekreft(null)} disabled={opptatt} className={KNAPP_LITEN}>
                  Avbryt
                </button>
              </form>
            ) : (
              <form action={gi} className="space-y-2">
                {felles}
                <input type="hidden" name="navn" value={navn ?? epost.split('@')[0]} />
                <div className="flex flex-wrap items-end gap-2">
                  {valg.length > 0 && (
                    <label className="min-w-40 flex-1">
                      <span className="mb-1 block text-xs font-semibold">
                        Rolle i {system.navn}
                      </span>
                      <select
                        name="rolle"
                        value={valgt}
                        onChange={(e) => settValgt(e.target.value)}
                        disabled={opptatt}
                        className={`${FELT} py-1.5 text-sm`}
                      >
                        {valg.map((r) => (
                          <option key={r.verdi} value={r.verdi}>
                            {r.etikett}
                            {r.verdi === nåværende ? ' (nå)' : ''}
                            {r.ny ? ' – ny' : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {/* Personen mangler innlogging. For auth-nøklede systemer MÅ
                      den lages før tilgangsraden kan skrives, så passordet er
                      påkrevd. For e-postnøklede genereres det om feltet står
                      tomt. */}
                  {!celle?.harKonto && (
                    <label className="min-w-40 flex-1">
                      <span className="mb-1 block text-xs font-semibold">
                        Midlertidig passord{system.krevArPassord ? '' : ' (valgfritt)'}
                      </span>
                      <input
                        name="midlertidigPassord"
                        type="text"
                        autoComplete="off"
                        required={system.krevArPassord}
                        minLength={8}
                        disabled={opptatt}
                        className={`${FELT_KODE} py-1.5`}
                      />
                    </label>
                  )}

                  {!uendret && (
                    <button type="submit" disabled={opptatt} className={KNAPP_PRIMÆR}>
                      {gir ? (
                        <>
                          <Snurr /> Lagrer …
                        </>
                      ) : !harTilgang ? (
                        'Gi tilgang'
                      ) : deaktivert ? (
                        'Aktiver igjen'
                      ) : (
                        'Lagre rolle'
                      )}
                    </button>
                  )}
                </div>

                {valgtRolle?.beskrivelse && (
                  <p className="text-xs text-[var(--blekk-svak)]">
                    {valgtRolle.beskrivelse}
                    {valgtRolle.iBruk !== null && ` ${valgtRolle.iBruk} har rollen i dag.`}
                  </p>
                )}
                <p className="text-[11px] text-[var(--blekk-svak)]">
                  Skriver i: {system.skrivbarVei}
                </p>

                {harTilgang && !deaktivert && (
                  <button
                    type="button"
                    onClick={() => settBekreft('fjern')}
                    disabled={opptatt}
                    className={KNAPP_FARLIG}
                  >
                    Ta bort tilgang
                  </button>
                )}
              </form>
            )}

            {/* ── Kontoen (innloggingen) ── */}
            {kanEndreKonto && celle?.authId && (
              <div className="space-y-2 border-t border-dashed border-[var(--kant)] pt-3">
                <p className="text-xs font-semibold">Innloggingen</p>
                {bekreft === 'slett' ? (
                  <form action={slett} className="flex flex-wrap items-center gap-2 border-2 border-hm-red p-2">
                    {felles}
                    <input type="hidden" name="brukerId" value={celle.authId} />
                    <span className="text-sm">
                      Slette innloggingen i <strong>{system.navn}</strong> for godt? Historikk i
                      appen vil peke på en bruker som ikke finnes. Sperring kan angres; dette kan ikke.
                    </span>
                    <button type="submit" disabled={opptatt} className={KNAPP_FARLIG}>
                      {sletter ? <><Snurr /> Sletter …</> : 'Ja, slett'}
                    </button>
                    <button type="button" onClick={() => settBekreft(null)} disabled={opptatt} className={KNAPP_LITEN}>
                      Avbryt
                    </button>
                  </form>
                ) : passordÅpent ? (
                  <form action={passord} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="systemId" value={system.id} />
                    <input type="hidden" name="brukerId" value={celle.authId} />
                    <input
                      name="passord"
                      type="text"
                      required
                      minLength={8}
                      autoComplete="off"
                      placeholder="nytt passord, minst 8 tegn"
                      aria-label={`Nytt passord i ${system.navn}`}
                      disabled={opptatt}
                      className={`${FELT_KODE} w-56 flex-1 py-1.5`}
                    />
                    <button type="submit" disabled={opptatt} className={KNAPP_LITEN}>
                      {setterPassord ? <><Snurr /> Setter …</> : 'Sett passord'}
                    </button>
                    <button type="button" onClick={() => settPassordÅpent(false)} disabled={opptatt} className={KNAPP_LITEN}>
                      Avbryt
                    </button>
                  </form>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => settPassordÅpent(true)} disabled={opptatt} className={KNAPP_LITEN}>
                      Nytt passord
                    </button>
                    {/* Måltilstanden står i skjemaet – se settSperret. */}
                    <form action={sperr}>
                      <input type="hidden" name="systemId" value={system.id} />
                      <input type="hidden" name="brukerId" value={celle.authId} />
                      <input type="hidden" name="sperret" value={celle.kontoSperret ? 'nei' : 'ja'} />
                      <button
                        type="submit"
                        disabled={opptatt}
                        className={celle.kontoSperret ? KNAPP_LITEN : KNAPP_FARLIG}
                      >
                        {sperrer ? (
                          <>
                            <Snurr /> Endrer …
                          </>
                        ) : celle.kontoSperret ? (
                          'Åpne konto'
                        ) : (
                          'Sperr'
                        )}
                      </button>
                    </form>
                    <button
                      type="button"
                      onClick={() => settBekreft('slett')}
                      disabled={opptatt}
                      className={KNAPP_LITEN}
                      title={`Sletter innloggingen for godt i ${system.navn}`}
                    >
                      Slett
                    </button>
                  </div>
                )}
              </div>
            )}

            {melding?.feil && (
              <p
                role="alert"
                className="border-l-4 border-hm-red bg-hm-red/10 p-2 text-sm font-semibold text-hm-red-ink"
              >
                {melding.feil}
              </p>
            )}
            {melding?.ok && (
              <p role="status" className="border-l-4 border-hm-green bg-hm-green/10 p-2 text-sm">
                {melding.ok}
              </p>
            )}
          </>
        )}
      </div>
      </details>
    </li>
  )
}

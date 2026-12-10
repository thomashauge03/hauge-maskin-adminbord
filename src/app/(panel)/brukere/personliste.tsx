'use client'

import { useDeferredValue, useMemo, useState } from 'react'
import { FELT, Kort, VELGER } from '@/components/ui'
import { visSiden, visTelefon } from '@/lib/format'
import { passerPerson } from '@/lib/personsok'
import { PersonPanel } from './person-panel'
import { Initialer, Tilgangsbrikke, harTilgangI } from './personbiter'
import type { PersonVisning, SystemVisning } from './visning'

type Filter = 'alle' | 'med' | 'uten'
type Sortering = 'navn' | 'tilgang' | 'sist'

/**
 * Én rad per person: navn, kontaktinfo og hvilke systemer personen kommer inn
 * i. Alt annet ligger i personpanelet.
 *
 * Erstatter matrisen med én kolonne per system. Med tolv systemer ble den
 * bredere enn skjermen, cellene ble forkortelser, og spørsmålet «hva har Ola
 * tilgang til» krevde å følge en rad på tvers av kolonner man måtte rulle til.
 * Her står svaret som brikker under navnet, og bare systemene personen faktisk
 * er i – tomrommene i matrisen var de fleste cellene.
 */
export function Personliste({
  personer,
  systemer,
  erEier,
  naa,
  lest,
}: {
  personer: PersonVisning[]
  systemer: SystemVisning[]
  erEier: boolean
  naa: number
  /** «11/12 system lest» – sier at et system kan mangle. */
  lest: string
}) {
  const [søk, settSøk] = useState('')
  const utsattSøk = useDeferredValue(søk)
  const [filter, settFilter] = useState<Filter>('alle')
  const [systemFilter, settSystemFilter] = useState('')
  const [sortering, settSortering] = useState<Sortering>('navn')
  const [åpen, settÅpen] = useState<{ epost: string; system: string | null } | null>(null)

  const antall = useMemo(
    () => ({
      alle: personer.length,
      med: personer.filter((p) => p.antallMedTilgang > 0).length,
      uten: personer.filter((p) => p.antallMedTilgang === 0).length,
    }),
    [personer],
  )

  const treff = useMemo(() => {
    const ut = personer.filter(
      (p) =>
        (filter === 'alle' || (filter === 'med') === p.antallMedTilgang > 0) &&
        (!systemFilter || harTilgangI(p.celler[systemFilter])) &&
        passerPerson(p, utsattSøk),
    )
    const navnet = (p: PersonVisning) => p.navn ?? p.epost
    return ut.sort((a, b) =>
      sortering === 'tilgang'
        ? b.antallMedTilgang - a.antallMedTilgang || navnet(a).localeCompare(navnet(b), 'nb')
        : sortering === 'sist'
          ? (b.sistInnlogget ?? '').localeCompare(a.sistInnlogget ?? '')
          : // Personer uten navn sist: en e-post midt blant navnene ser ut
            // som en feil, og de er sjelden dem man leter etter.
            Number(a.navn === null) - Number(b.navn === null) ||
            navnet(a).localeCompare(navnet(b), 'nb'),
    )
  }, [personer, filter, systemFilter, sortering, utsattSøk])

  // Hentes fra lista ved hver tegning, så panelet viser det serveren nettopp
  // hentet etter en endring – ikke en kopi fra da det ble åpnet. Er personen
  // slettet fra alle systemene, står panelet likevel, så svaret «er slettet»
  // ikke forsvinner sammen med personen.
  const valgt = åpen
    ? (personer.find((p) => p.epost === åpen.epost) ?? {
        epost: åpen.epost,
        navn: null,
        telefon: null,
        antallMedTilgang: 0,
        sistInnlogget: null,
        celler: {},
      })
    : undefined

  const faner: { verdi: Filter; tekst: string }[] = [
    { verdi: 'alle', tekst: 'Alle' },
    { verdi: 'med', tekst: 'Med tilgang' },
    { verdi: 'uten', tekst: 'Uten tilgang' },
  ]

  return (
    <Kort>
      <div className="space-y-3 border-b-2 border-[var(--kant)] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="hm-display text-base">Personer</h2>
          <span className="text-xs text-[var(--blekk-svak)]">{lest}</span>
        </div>

        <input
          type="search"
          value={søk}
          onChange={(e) => settSøk(e.target.value)}
          placeholder="Søk på navn, e-post eller nummer"
          aria-label="Søk på navn, e-post eller nummer"
          className={`${FELT} py-2`}
        />

        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Vis" className="flex border-2 border-[var(--kant)]">
            {faner.map((f) => (
              <button
                key={f.verdi}
                type="button"
                aria-pressed={filter === f.verdi}
                onClick={() => settFilter(f.verdi)}
                className="min-h-9 cursor-pointer px-3 text-xs font-semibold aria-pressed:bg-[var(--blekk)] aria-pressed:text-[var(--flate)] pointer-coarse:min-h-11 [&:not(:first-child)]:border-l-2 [&:not(:first-child)]:border-[var(--kant)]"
              >
                {f.tekst} <span className="hm-tall opacity-70">{antall[f.verdi]}</span>
              </button>
            ))}
          </div>

          <select
            value={systemFilter}
            onChange={(e) => settSystemFilter(e.target.value)}
            aria-label="Bare de med tilgang i et system"
            className={VELGER}
          >
            <option value="">Alle systemer</option>
            {systemer.map((s) => (
              <option key={s.id} value={s.id}>
                Har tilgang i {s.navn}
              </option>
            ))}
          </select>

          <select
            value={sortering}
            onChange={(e) => settSortering(e.target.value as Sortering)}
            aria-label="Sorter"
            className={`${VELGER} sm:ml-auto`}
          >
            <option value="navn">Navn A–Å</option>
            <option value="tilgang">Flest tilganger</option>
            <option value="sist">Sist innlogget</option>
          </select>
        </div>

        <p role="status" className="text-xs text-[var(--blekk-svak)]">
          Viser {treff.length} av {personer.length} · trykk på en person for{' '}
          {erEier ? 'å se og endre tilgangen' : 'å se tilgangen'}
        </p>
      </div>

      {treff.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-[var(--blekk-svak)]">
          Ingen passer søket.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--kant)]">
          {treff.map((p) => (
            <Personrad
              key={p.epost}
              person={p}
              systemer={systemer}
              naa={naa}
              åpne={() => settÅpen({ epost: p.epost, system: null })}
            />
          ))}
        </ul>
      )}

      {valgt && (
        <PersonPanel
          person={valgt}
          systemer={systemer}
          erEier={erEier}
          naa={naa}
          fokusSystem={åpen?.system ?? null}
          lukk={() => settÅpen(null)}
        />
      )}
    </Kort>
  )
}

function Personrad({
  person,
  systemer,
  naa,
  åpne,
}: {
  person: PersonVisning
  systemer: SystemVisning[]
  naa: number
  åpne: () => void
}) {
  const medTilgang = systemer.filter((s) => harTilgangI(person.celler[s.id]))

  return (
    <li>
      <button
        type="button"
        onClick={åpne}
        className="group flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left hover:bg-[var(--flate-2)]"
      >
        <Initialer person={person} />

        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="truncate font-semibold group-hover:underline">
              {person.navn ?? person.epost}
            </span>
            <span className="hm-tall shrink-0 text-xs text-[var(--blekk-svak)]">
              {person.sistInnlogget ? `inne ${visSiden(person.sistInnlogget, naa)}` : 'aldri inne'}
            </span>
          </span>
          <span className="block truncate text-xs text-[var(--blekk-svak)]">
            {person.navn ? person.epost : null}
            {person.navn && person.telefon ? ' · ' : null}
            {person.telefon ? visTelefon(person.telefon) : null}
          </span>

          <span className="mt-2 flex flex-wrap gap-1.5">
            {medTilgang.length === 0 ? (
              <span className="text-xs text-[var(--blekk-svak)] italic">
                Ingen tilgang – bare konto
              </span>
            ) : (
              medTilgang.map((s) => (
                <Tilgangsbrikke key={s.id} system={s} celle={person.celler[s.id]} />
              ))
            )}
          </span>
        </span>

        <span aria-hidden="true" className="self-center text-xl text-[var(--blekk-svak)]">
          ›
        </span>
      </button>
    </li>
  )
}

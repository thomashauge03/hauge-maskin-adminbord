import type { Metadata } from 'next'
import { krevAdmin } from '@/lib/auth'
import { hentKopikjoringer } from '@/lib/sikkerhetskopi'
import { faktiskStatus, MAKS_ALDER_DAGER, vurderKopier } from '@/lib/kopistatus'
import { Kodebit, Kort, KortTittel, Merke, Seksjonstittel, type MerkeType } from '@/components/ui'
import { visBytes, visDatoTid } from '@/lib/format'

export const metadata: Metadata = { title: 'Sikkerhetskopi' }

const merke: Record<string, { type: MerkeType; tekst: string }> = {
  ok: { type: 'grønn', tekst: 'ok' },
  delvis: { type: 'gul', tekst: 'delvis' },
  feil: { type: 'rød', tekst: 'feilet' },
  kjorer: { type: 'nøytral', tekst: 'kjører' },
}

export default async function SikkerhetskopiSide() {
  await krevAdmin()
  const { kjoringer, hentetMs: naa } = await hentKopikjoringer(30)
  const v = vurderKopier(kjoringer, naa)

  return (
    <div className="space-y-7">
      <Seksjonstittel
        under={`Alle databasene kopieres hver uke til PC-en, kryptert. Blir den siste gode kopien eldre enn ${MAKS_ALDER_DAGER} dager, blir forsiden rød.`}
      >
        Sikkerhetskopi
      </Seksjonstittel>

      <Kort>
        <KortTittel>{v.tittel}</KortTittel>
        <div className="space-y-2 px-4 py-3 text-sm">
          <p>
            Kopien tas av Oppgaveplanlegging i Windows hver søndag kl. 03, eller
            så snart PC-en er på hvis den sto av. Den lagres i{' '}
            <Kodebit>C:\Users\thoma\Sikkerhetskopier\hauge-maskin</Kodebit>, og de
            siste 26 ukene beholdes. Filene i lagringsbøttene lagres bare én gang
            uansett hvor mange uker de er med i.
          </p>
          <p>
            Ta en kopi nå: <Kodebit>npm run kopi</Kodebit> i hauge-maskin-adminbord.
            Åpne en kopi: <Kodebit>npm run kopi:gjenopprett -- &lt;fil&gt; --ut &lt;mappe&gt;</Kodebit>.
            Det krever passordfrasen fra passordbehandleren.
          </p>
          {v.niva === 'aldri' || kjoringer[0]?.melding?.includes('Nøkkelen mangler') ? (
            <p className="font-semibold">
              Første gang: kjør <Kodebit>npm run kopi:nokkel</Kodebit> og velg en
              passordfrase. Uten den kan ingen kopi tas.
            </p>
          ) : null}
        </div>
      </Kort>

      {kjoringer.length > 0 && (
        <Kort>
          <KortTittel>Siste kjøringer</KortTittel>
          <ul>
            {kjoringer.map((k) => {
              const status = faktiskStatus(k, naa)
              return (
                <li key={k.id} className="space-y-1.5 border-b border-[var(--kant)] px-4 py-3 last:border-b-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="hm-tall text-sm text-[var(--blekk-svak)]">{visDatoTid(k.startet)}</span>
                    <Merke type={merke[status].type}>{merke[status].tekst}</Merke>
                    {k.byte != null && <span className="text-sm">{visBytes(k.byte)} nytt</span>}
                  </div>
                  {k.melding && <p className="text-sm">{k.melding}</p>}
                  {k.prosjekter.length > 0 && (
                    <ul className="grid gap-x-6 gap-y-0.5 text-xs text-[var(--blekk-svak)] md:grid-cols-2">
                      {k.prosjekter.map((p) => (
                        <li key={p.ref}>
                          <strong className="text-[var(--blekk)]">{p.navn}</strong>{' '}
                          {p.feil
                            ? <span className="text-hm-red-ink">feilet: {p.feil}</span>
                            : `${p.tabeller} tabeller, ${p.rader?.toLocaleString('nb-NO')} rader, ${p.filer} filer`}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              )
            })}
          </ul>
        </Kort>
      )}
    </div>
  )
}

import type { Metadata } from 'next'
import { krevAdmin } from '@/lib/auth'
import { lagServerKlient } from '@/lib/supabase/server'
import { Kort, KortTittel, Merke, Seksjonstittel, TomTilstand } from '@/components/ui'
import { visSiden } from '@/lib/format'

export const metadata: Metadata = { title: 'Feil' }

type Rad = {
  id: number
  app: string
  melding: string
  kilde: string | null
  stakk: string | null
  sti: string | null
  nettleser: string | null
  antall: number
  forste: string
  siste: string
}

async function hentFeil(): Promise<{ rader: Rad[]; hentetMs: number }> {
  const supabase = await lagServerKlient()
  const { data } = await supabase
    .from('klientfeil')
    .select('id, app, melding, kilde, stakk, sti, nettleser, antall, forste, siste')
    .order('siste', { ascending: false })
    .limit(200)
  return { rader: (data ?? []) as Rad[], hentetMs: Date.now() }
}

export default async function FeilSide() {
  await krevAdmin()
  const { rader, hentetMs } = await hentFeil()
  const sisteDøgn = rader.filter((r) => hentetMs - new Date(r.siste).getTime() < 86_400_000)

  return (
    <div className="space-y-7">
      <Seksjonstittel
        under={`Feil som har skjedd i nettleseren hos brukerne av appene. Samme feil i samme app samles på én linje med teller. Ryddes etter 90 dager.${sisteDøgn.length ? ` ${sisteDøgn.length} sett siste døgn.` : ''}`}
      >
        Feil
      </Seksjonstittel>

      {rader.length === 0 ? (
        <TomTilstand tittel="Ingen feil meldt">
          Appene melder feil hit fra nettleseren. Står det tomt, har ingen bruker
          truffet en feil, eller snutten mangler i appen (se docs/FEILSPORING.md).
        </TomTilstand>
      ) : (
        <Kort>
          <KortTittel>Siste først</KortTittel>
          <ul>
            {rader.map((r) => (
              <li key={r.id} className="space-y-1 border-b border-[var(--kant)] px-4 py-3 last:border-b-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Merke type="svart">{r.app}</Merke>
                  <span className="hm-tall text-sm">{r.antall}×</span>
                  <span className="text-sm text-[var(--blekk-svak)]">
                    sist {visSiden(r.siste, hentetMs)}, først {visSiden(r.forste, hentetMs)}
                  </span>
                </div>
                <p className="text-sm font-semibold break-words">{r.melding}</p>
                <p className="text-xs text-[var(--blekk-svak)] break-all">
                  {[r.sti, r.kilde, r.nettleser].filter(Boolean).join(' · ')}
                </p>
                {r.stakk && (
                  <details className="text-xs">
                    <summary className="cursor-pointer text-[var(--blekk-svak)]">Stakk</summary>
                    <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all">{r.stakk}</pre>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </Kort>
      )}
    </div>
  )
}

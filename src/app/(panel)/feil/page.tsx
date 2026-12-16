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
  side: 'nettleser' | 'server' | 'database'
  antall: number
  forste: string
  siste: string
}

type Nedetid = { id: number; app: string; adresse: string; start: string; slutt: string | null; melding: string | null }

async function hentFeil(): Promise<{ rader: Rad[]; nedetid: Nedetid[]; hentetMs: number }> {
  const supabase = await lagServerKlient()
  const { data: nede } = await supabase
    .from('nedetid')
    .select('id, app, adresse, start, slutt, melding')
    .order('start', { ascending: false })
    .limit(20)
  const { data } = await supabase
    .from('klientfeil')
    .select('id, app, melding, kilde, stakk, sti, nettleser, side, antall, forste, siste')
    .order('siste', { ascending: false })
    .limit(200)
  return { rader: (data ?? []) as Rad[], nedetid: (nede ?? []) as Nedetid[], hentetMs: Date.now() }
}

export default async function FeilSide() {
  await krevAdmin()
  const { rader, nedetid, hentetMs } = await hentFeil()
  const nedeNå = nedetid.filter((n) => !n.slutt)
  const sisteDøgn = rader.filter((r) => hentetMs - new Date(r.siste).getTime() < 86_400_000)

  return (
    <div className="space-y-7">
      <Seksjonstittel
        under={`Feil i appene: i nettleseren hos brukerne, på serverne og i databasene. Vakta ser etter hvert kvarter. Samme feil i samme app samles på én linje med teller. Ryddes etter 90 dager.${sisteDøgn.length ? ` ${sisteDøgn.length} sett siste døgn.` : ''}`}
      >
        Feil
      </Seksjonstittel>

      {nedetid.length > 0 && (
        <Kort>
          <KortTittel>{nedeNå.length ? `Nede nå: ${nedeNå.map((n) => n.app).join(', ')}` : 'Nedetid'}</KortTittel>
          <ul>
            {nedetid.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center gap-2 border-b border-[var(--kant)] px-4 py-2 text-sm last:border-b-0">
                <Merke type={n.slutt ? 'nøytral' : 'svart'}>{n.app}</Merke>
                <span>
                  {n.slutt ? 'nede ' : 'nede siden '}
                  {visSiden(n.start, hentetMs)}
                  {n.slutt ? `, oppe igjen ${visSiden(n.slutt, hentetMs)}` : ''}
                </span>
                <span className="text-[var(--blekk-svak)]">{n.melding}</span>
              </li>
            ))}
          </ul>
        </Kort>
      )}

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
                  <Merke type="nøytral">{r.side}</Merke>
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

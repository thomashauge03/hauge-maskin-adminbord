import Link from 'next/link'
import { hentKopikjoringer } from '@/lib/sikkerhetskopi'
import { vurderKopier } from '@/lib/kopistatus'
import { visBytes, visSiden } from '@/lib/format'

/* ═══════════════════════════════════════════════════════════
   Én linje om sikkerhetskopien på forsiden, rød når den svikter.

   Alltid synlig, også når alt er i orden: en kopi man ikke ser, er
   en kopi man glemmer å savne. Er den grønn, tar den én linje.
   ═══════════════════════════════════════════════════════════ */

export async function Kopivarsel() {
  const { kjoringer, hentetMs: naa } = await hentKopikjoringer(10)
  const v = vurderKopier(kjoringer, naa)
  const sist = v.sisteOk

  if (v.niva === 'ok' && sist) {
    return (
      <p className="text-sm text-[var(--blekk-svak)]">
        <span className="mr-1.5 inline-block h-2 w-2 bg-hm-green" aria-hidden="true" />
        Sikkerhetskopi tatt {visSiden(sist.ferdig, naa)}, {sist.prosjekter.length} databaser,{' '}
        {visBytes(sist.byte)} nytt.{' '}
        <Link href="/sikkerhetskopi" className="underline">
          Se kopiene
        </Link>
      </p>
    )
  }

  return (
    <div className="border-2 border-hm-red bg-[var(--flate-opp)]">
      <div className="hm-varselstriper h-1.5" aria-hidden="true" />
      <div className="px-4 py-3 text-sm">
        <p className="font-bold text-hm-red-ink">{v.tittel}</p>
        <p className="mt-1 text-[var(--blekk-svak)]">
          {sist
            ? `Siste gode kopi ble tatt ${visSiden(sist.ferdig, naa)}. `
            : 'Ingen av databasene har noen kopi hos Supabase på gratisplanen. '}
          <Link href="/sikkerhetskopi" className="underline">
            Se hva som er galt
          </Link>
          .
        </p>
      </div>
    </div>
  )
}

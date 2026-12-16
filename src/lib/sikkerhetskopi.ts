import { lagServerKlient } from '@/lib/supabase/server'
import type { Kopikjoring } from '@/lib/kopistatus'
import 'server-only'

/*
 * Leses som den innloggede: tabellen er åpen for admins og ingen andre.
 * hentetMs følger med, som i kontoar.ts, fordi visningen trenger et
 * tidspunkt å regne alder fra, og komponentene ikke skal kalle Date.now().
 */
export async function hentKopikjoringer(
  antall = 30,
): Promise<{ kjoringer: Kopikjoring[]; hentetMs: number }> {
  const supabase = await lagServerKlient()
  const { data } = await supabase
    .from('sikkerhetskopier')
    .select('id, startet, ferdig, status, byte, melding, prosjekter')
    .order('startet', { ascending: false })
    .limit(antall)
  return { kjoringer: (data ?? []) as Kopikjoring[], hentetMs: Date.now() }
}

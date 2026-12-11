import { supabaseAdmin } from '@/lib/supabase/admin'
import type { AdminBruker } from '@/lib/typer'
import 'server-only'

/**
 * Stopper en eier her fra å ta over en konto med Techauge-tilgang.
 *
 * Radsikkerheten holder Techauge-dataene unna Hauge Maskin-brukere
 * (er_techauge(), og 0036 hindrer at noen gir seg selv flagget). Men
 * brukersidene her bruker service role-nøkkelen: en eier kunne satt et
 * nytt passord på kontoen, logget inn som den og lest alt. Da hjelper
 * ingen policy. Bare den som selv har Techauge-tilgang, kan endre en slik
 * konto herfra.
 *
 * Kontoene i navet har samme id som raden i admin_brukere, så oppslaget
 * treffer bare der. En konto med samme id i et annet prosjekt er i praksis
 * umulig (uuid), og ville uansett ikke gitt tilgang til Techauge.
 *
 * Gir feilmeldingen, eller null når det er greit.
 */
export async function vernTechaugekonto(brukerId: string, meg: AdminBruker): Promise<string | null> {
  if (meg.techauge) return null
  const { data, error } = await supabaseAdmin
    .from('admin_brukere')
    .select('techauge')
    .eq('id', brukerId)
    .maybeSingle()
  // Feiler oppslaget, vet vi ikke, og da er nei det trygge svaret.
  if (error) return 'Kunne ikke sjekke om kontoen er beskyttet. Ingenting er endret.'
  return data?.techauge === true
    ? 'Kontoen har Techauge-tilgang og kan bare endres av noen som har det selv.'
    : null
}

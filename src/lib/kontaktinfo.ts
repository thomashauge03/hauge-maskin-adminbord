import 'server-only'

import { supabaseAdmin } from '@/lib/supabase/admin'
import { velgKontaktinfo, type Kontaktinfo, type Kontaktkilde } from '@/lib/kontaktvalg'

/**
 * Navn og mobilnummer per e-post, til Brukere-siden.
 *
 * Systemenes auth.users har verken navn eller nummer for de fleste – feltet
 * `phone` er tomt overalt. Det som finnes, ligger i navets egne registre:
 * personer (adminbordet), kalender.medlem (Kalender) og broyting.bruker
 * (Brøytesystemet). Alle tre ligger i adminbordets database, så det er tre
 * lette spørringer mot én base, ikke én per system.
 *
 * Feiler en kilde, hoppes den over. Navn og nummer er en hjelp til å kjenne
 * igjen folk; siden skal ikke falle fordi Kalender har endret en kolonne.
 */
export async function hentKontaktinfo(): Promise<Map<string, Kontaktinfo>> {
  const [personer, medlemmer, sjåfører] = await Promise.all([
    supabaseAdmin.from('personer').select('epost, navn, telefon').limit(2000),
    supabaseAdmin.schema('kalender').from('medlem').select('epost, navn, telefon').limit(2000),
    supabaseAdmin
      .schema('broyting')
      .from('bruker')
      .select('epost, navn, fornavn, etternavn, telefon')
      .limit(2000),
  ])

  const kilder: Kontaktkilde[] = [
    (personer.data ?? []) as Kontaktkilde[number][],
    (medlemmer.data ?? []) as Kontaktkilde[number][],
    ((sjåfører.data ?? []) as (Kontaktkilde[number] & {
      fornavn: string | null
      etternavn: string | null
    })[]).map((s) => ({
      epost: s.epost,
      navn: s.navn || [s.fornavn, s.etternavn].filter(Boolean).join(' ') || null,
      telefon: s.telefon,
    })),
  ]

  return velgKontaktinfo(kilder)
}

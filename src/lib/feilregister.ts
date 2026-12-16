import { supabaseAdmin } from '@/lib/supabase/admin'
import { fingeravtrykk, vask, type Klientfeil, type Side } from '@/lib/klientfeil'
import 'server-only'

/*
 * Den ene veien inn i public.klientfeil for alt som ikke kommer fra
 * nettleseren: appenes serverfeil, adminbordets egne og det vakta finner i
 * databaseloggene. Egen fil fordi klientfeil.ts kjøres av testene uten
 * Next, og der finnes ikke server-only.
 */
export async function registrerFeil(
  app: string,
  feil: Klientfeil,
  side: Side,
  antall = 1,
  nettleser: string | null = null,
): Promise<boolean> {
  const rensket: Klientfeil = {
    melding: vask(feil.melding).slice(0, 500),
    kilde: feil.kilde ? vask(feil.kilde).slice(0, 300) : null,
    stakk: feil.stakk ? vask(feil.stakk).slice(0, 4000) : null,
    sti: feil.sti ? feil.sti.split(/[?#]/)[0].slice(0, 300) : null,
  }
  const { error } = await supabaseAdmin.rpc('registrer_klientfeil', {
    p_app: app,
    p_fingeravtrykk: fingeravtrykk(app, rensket, side),
    p_melding: rensket.melding,
    p_kilde: rensket.kilde,
    p_stakk: rensket.stakk,
    p_sti: rensket.sti,
    p_nettleser: nettleser,
    p_side: side,
    p_antall: antall,
  })
  if (error) console.error('feilen ble ikke lagret:', error.message)
  return !error
}

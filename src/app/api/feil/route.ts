import { supabaseAdmin } from '@/lib/supabase/admin'
import { appFraOpphav, fingeravtrykk, forMange, kortNettleser, lesKropp } from '@/lib/klientfeil'

/* ═══════════════════════════════════════════════════════════
   Mottak for feil fra nettleseren i appene (snutten i docs/FEILSPORING.md).

   Åpen med vilje, se src/lib/klientfeil.ts. Tilgangen er opphavet: bare
   appene i APPER slipper gjennom, og appen bestemmes av Origin, ikke av
   kroppen. Snutten bruker sendBeacon med tekst, som ikke utløser CORS-
   forhåndssjekk, og den bryr seg ikke om svaret. Derfor svarer ruta alltid
   204, også når den kaster meldingen: en avsender skal ikke kunne lære
   noe om hva som slapp gjennom.
   ═══════════════════════════════════════════════════════════ */

const TOMT = new Response(null, { status: 204 })

export async function POST(request: Request) {
  const app = appFraOpphav(request.headers.get('origin'))
  if (!app) return TOMT.clone()

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'ukjent'
  if (forMange(ip, Date.now())) return TOMT.clone()

  const feil = lesKropp(await request.text())
  if (!feil) return TOMT.clone()

  const { error } = await supabaseAdmin.rpc('registrer_klientfeil', {
    p_app: app,
    p_fingeravtrykk: fingeravtrykk(app, feil),
    p_melding: feil.melding,
    p_kilde: feil.kilde,
    p_stakk: feil.stakk,
    p_sti: feil.sti,
    p_nettleser: kortNettleser(request.headers.get('user-agent')),
  })
  if (error) console.error('klientfeil ble ikke lagret:', error.message)
  return TOMT.clone()
}

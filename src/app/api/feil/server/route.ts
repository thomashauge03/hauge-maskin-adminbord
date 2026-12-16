import { createHash } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { lesKropp } from '@/lib/klientfeil'
import { registrerFeil } from '@/lib/feilregister'

/* ═══════════════════════════════════════════════════════════
   Mottak for feil fra appenes egen serverkode.

   Ikke det samme som /api/feil: der kommer meldingen fra en nettleser, og
   appen leses av Origin. En server har ingen Origin å stole på, så her har
   hver app sin egen nøkkel (FEIL_NOKKEL i appens Vercel-prosjekt), og
   appen er den nøkkelen hører til. Bare hashen ligger i navet
   (public.feilnokler), så en lekkasje derfra gir ingen nøkler.

   Svarer 401 på ukjent nøkkel. Avsenderen er vår egen kode, og den skal
   kunne se i loggen at nøkkelen er feil.
   ═══════════════════════════════════════════════════════════ */

export async function POST(request: Request) {
  const oppgitt = request.headers.get('authorization')?.match(/^Bearer (.{32,200})$/)?.[1]
  if (!oppgitt) return new Response(null, { status: 401 })

  const hash = createHash('sha256').update(oppgitt).digest('hex')
  const { data } = await supabaseAdmin.from('feilnokler').select('app').eq('nokkel_hash', hash).maybeSingle()
  if (!data) return new Response(null, { status: 401 })

  const feil = lesKropp(await request.text())
  if (!feil) return new Response(null, { status: 400 })

  await registrerFeil(data.app, feil, 'server')
  return new Response(null, { status: 204 })
}

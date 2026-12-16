import type { Instrumentation } from 'next'

/*
 * Adminbordets egne serverfeil (sider, route handlers, server actions og
 * proxy) til siden Feil, som for de andre appene. Direkte inn i tabellen,
 * ikke via /api/feil/server: dette er mottakeren selv, og et kall til seg
 * selv ville feilet i den situasjonen vi vil vite om.
 *
 * Importen ligger inni funksjonen fordi instrumentation.ts også lastes i
 * edge-kjøretiden, der service-nøkkelen og node:crypto ikke finnes.
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  try {
    const { registrerFeil } = await import('@/lib/feilregister')
    const feil = err instanceof Error ? err : new Error(String(err))
    const digest = typeof err === 'object' && err && 'digest' in err ? String(err.digest) : null
    await registrerFeil(
      'adminbord',
      {
        melding: feil.message || digest || 'Ukjent feil',
        kilde: `${context.routeType} ${context.routePath}`,
        stakk: feil.stack ?? null,
        sti: request.path,
      },
      'server',
    )
  } catch {
    // Feilsporingen skal aldri selv bli grunnen til at en side feiler.
  }
}

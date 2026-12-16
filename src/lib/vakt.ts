/* ═══════════════════════════════════════════════════════════
   Vakta: det rene, uten nett og database, så testene kan kjøre det.
   Selve runden står i src/app/api/vakt/route.ts.
   ═══════════════════════════════════════════════════════════ */

/** Databasene, med navnet feilene får på siden Feil. */
export const DATABASER: Record<string, string> = {
  rxlkybaarxvyrrkkzjhj: 'navet',
  rmlczuhipndlvfvkpznm: 'tilbud-db',
  mrdcsqlmxftwgdjdogxv: 'grus-db',
  xghaogvmohevcgvnapvu: 'utleie-db',
  xxnumwvkrmoqwduwmdrh: 'rorlager-db',
  uimvobhdoawqyokgdfcb: 'lager-db',
  thypecauthhleewecgfu: 'qr-db',
}

/*
 * Vinduet en runde ser på. Låst til kvarteret, ikke «siste femten
 * minutter fra nå»: pg_cron treffer ikke på sekundet, og et glidende vindu
 * ville talt de samme linjene to ganger eller hoppet over noen. To minutter
 * bakover fordi loggene kommer inn med litt forsinkelse.
 */
export function vindu(naa: Date): { fra: Date; til: Date } {
  const kvarter = 15 * 60_000
  const til = new Date(Math.floor(naa.getTime() / kvarter) * kvarter - 2 * 60_000)
  return { fra: new Date(til.getTime() - kvarter), til }
}

/*
 * Supabase-loggene (ClickHouse, én tabell med `source`). Bare det som er en
 * feil hos oss: Postgres på ERROR og verre, edge-funksjoner som svarer 5xx
 * eller logger på error, og API-kall som får 5xx. Like meldinger slås
 * sammen med tall erstattet, så tusen like linjer blir én rad med antall.
 */
export const LOGG_SQL = `select source, any(event_message) as melding, count() as n,
  any(log_attributes['request.pathname']) as sti, any(log_attributes['request.path']) as sti2
from logs
where (source = 'postgres_logs' and log_attributes['parsed.error_severity'] in ('ERROR','FATAL','PANIC'))
   or (source = 'function_edge_logs' and toInt32OrZero(log_attributes['response.status_code']) >= 500)
   or (source = 'function_logs' and lower(log_attributes['level']) = 'error')
   or (source = 'edge_logs' and toInt32OrZero(log_attributes['response.status_code']) >= 500)
group by source, replaceRegexpAll(event_message, '[0-9]+', '#')
order by n desc limit 30`

const KILDENAVN: Record<string, string> = {
  postgres_logs: 'Postgres',
  function_edge_logs: 'Edge-funksjon',
  function_logs: 'Edge-funksjon',
  edge_logs: 'API',
}

export type LoggRad = { source: string; melding: string; n: number; sti?: string; sti2?: string }

export function tolkLoggRad(r: LoggRad) {
  const sti = r.sti || r.sti2 || null
  return {
    feil: {
      melding: `${KILDENAVN[r.source] ?? r.source}: ${String(r.melding ?? '').trim() || 'uten melding'}`,
      kilde: r.source,
      stakk: null,
      sti,
    },
    antall: Math.max(1, Number(r.n) || 1),
  }
}

/** pg_net-kall som feilet: jobber som kaller en app, og som pg_cron likevel kaller «succeeded». */
export const PGNET_SQL = `select coalesce(status_code::text, 'ingen svar') as status,
  coalesce(error_msg, left(content, 200), '') as melding, count(*)::int as n
from net._http_response
where created >= $1::timestamptz and created < $2::timestamptz
  and (timed_out or error_msg is not null or status_code >= 500)
group by 1, 2
order by n desc
limit 20`

/** Svaret fra en app regnes som nede bare ved 5xx eller ingen svar. 4xx er appen som svarer. */
export function erNede(status: number | null): boolean {
  return status === null || status >= 500
}

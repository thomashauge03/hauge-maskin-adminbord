// Spørringene som leser en database ut: hvilke tabeller, skjemaet som SQL og
// selve radene. pg_dump finnes ikke på denne PC-en, og en ekte tilkobling ville
// krevd databasepassordene, som ingen av appene har. Alt går derfor gjennom
// Supabase sitt Management-API, skrivebeskyttet.

// Supabase eier disse skjemaene og lager dem selv i et nytt prosjekt. Av dem
// tas bare tabellene i EKSTRA med, fordi de har innhold appene ikke kan miste:
// brukerne med passord-hasher, fillista og de faste jobbene.
export const SYSTEMSKJEMA = [
  'pg_catalog', 'information_schema', 'auth', 'storage', 'realtime', 'supabase_functions',
  'extensions', 'graphql', 'graphql_public', 'pgsodium', 'pgsodium_masks', 'vault', 'net',
  'cron', 'supabase_migrations', 'pgbouncer', '_realtime', '_analytics', '_supavisor', 'pgtle',
  'topology', 'tiger', 'tiger_data',
]

export const EKSTRA = [
  ['auth', 'users'],
  ['auth', 'identities'],
  ['storage', 'buckets'],
  ['storage', 'objects'],
  ['cron', 'job'],
  ['supabase_migrations', 'schema_migrations'],
]

const lit = (s) => `'${String(s).replace(/'/g, "''")}'`
const SYS = SYSTEMSKJEMA.map(lit).join(', ')
const EKS = EKSTRA.map(([s, t]) => `(${lit(s)}, ${lit(t)})`).join(', ')

// Skjema som er appenes egne: ikke Supabase sine, ikke pg_temp o.l., og ikke
// laget av en utvidelse.
const EGNE_SKJEMA = `
  select n.oid, n.nspname from pg_namespace n
   where n.nspname not in (${SYS}) and n.nspname not like 'pg\\_%'
     and not exists (select 1 from pg_depend d
                      where d.classid = 'pg_namespace'::regclass and d.objid = n.oid and d.deptype = 'e')`

export const TABELLER = `
with sk as (${EGNE_SKJEMA})
select n.nspname as skjema, c.relname as tabell,
       pg_total_relation_size(c.oid)::bigint as storrelse,
       greatest(c.reltuples, 0)::bigint as anslag,
       (select json_agg(json_build_object(
                 'navn', a.attname,
                 'type', format_type(a.atttypid, a.atttypmod),
                 'generert', a.attgenerated <> '',
                 'identitet', a.attidentity) order by a.attnum)
          from pg_attribute a
         where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as kolonner
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where c.relkind in ('r', 'p') and not c.relispartition
   and ((n.oid in (select oid from sk)
         and not exists (select 1 from pg_depend d
                          where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e'))
        or (n.nspname, c.relname) in (${EKS}))
 order by 1, 2`

export const SEKVENSER = `
with sk as (${EGNE_SKJEMA})
select schemaname as skjema, sequencename as navn, last_value::text as verdi
  from pg_sequences where schemaname in (select nspname from sk)
 order by 1, 2`

export const FILER = `
select bucket_id as botte, name as navn,
       coalesce((metadata->>'size')::bigint, 0) as storrelse,
       metadata->>'mimetype' as type,
       coalesce(metadata->>'eTag', '') as etag,
       updated_at::text as endret
  from storage.objects
 where name is not null and right(name, 1) <> '/'
 order by 1, 2`

/**
 * Skjemaet som SQL, i en rekkefølge som lar seg kjøre i et tomt prosjekt.
 *
 * Standardverdier, begrensninger og indekser kommer etter funksjonene, fordi de
 * ofte kaller appenes egne funksjoner. Visninger og funksjoner kan likevel
 * avhenge av hverandre begge veier; gjenopprettingen kjører derfor i flere
 * runder og prøver det som feilet på nytt (se gjenopprett.mjs).
 */
export const SKJEMA_SQL = `
with sk as (${EGNE_SKJEMA}),
ext as (select classid, objid from pg_depend where deptype = 'e'),
q as (
  select c.oid, c.relkind, c.relname, n.nspname, c.relrowsecurity, c.relforcerowsecurity,
         c.reloptions, c.relacl, format('%I.%I', n.nspname, c.relname) as navn
    from pg_class c join sk n on n.oid = c.relnamespace
   where c.relkind in ('r', 'p', 'v', 'm', 'S')
     and not exists (select 1 from ext e where e.classid = 'pg_class'::regclass and e.objid = c.oid)
),
f as (
  select p.oid, p.proname, n.nspname, p.proacl, p.proowner
    from pg_proc p join sk n on n.oid = p.pronamespace
   where p.prokind in ('f', 'p')
     and not exists (select 1 from ext e where e.classid = 'pg_proc'::regclass and e.objid = p.oid)
)
select fase, sql from (
  select 1 as fase, 0::bigint as nr, format('create schema if not exists %I;', nspname) as sql
    from sk where nspname <> 'public'
  union all
  select 2, 0, format('create extension if not exists %I with schema %I;', e.extname, n.nspname)
    from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname <> 'plpgsql'
  union all
  select 3, t.oid::bigint, format('create type %I.%I as enum (%s);', n.nspname, t.typname,
         (select coalesce(string_agg(quote_literal(enumlabel), ', ' order by enumsortorder), '')
            from pg_enum where enumtypid = t.oid))
    from pg_type t join sk n on n.oid = t.typnamespace
   where t.typtype = 'e'
     and not exists (select 1 from ext e where e.classid = 'pg_type'::regclass and e.objid = t.oid)
  union all
  select 3, t.oid::bigint, format('create domain %I.%I as %s%s%s%s;', n.nspname, t.typname,
         format_type(t.typbasetype, t.typtypmod),
         case when t.typnotnull then ' not null' else '' end,
         coalesce(' default ' || t.typdefault, ''),
         coalesce((select string_agg(' constraint ' || quote_ident(conname) || ' ' || pg_get_constraintdef(oid), '')
                     from pg_constraint where contypid = t.oid), ''))
    from pg_type t join sk n on n.oid = t.typnamespace
   where t.typtype = 'd'
     and not exists (select 1 from ext e where e.classid = 'pg_type'::regclass and e.objid = t.oid)
  union all
  select 3, t.oid::bigint, format('create type %I.%I as (%s);', n.nspname, t.typname,
         (select string_agg(format('%I %s', a.attname, format_type(a.atttypid, a.atttypmod)), ', ' order by a.attnum)
            from pg_attribute a where a.attrelid = t.typrelid and a.attnum > 0 and not a.attisdropped))
    from pg_type t join sk n on n.oid = t.typnamespace join pg_class c on c.oid = t.typrelid
   where t.typtype = 'c' and c.relkind = 'c'
     and not exists (select 1 from ext e where e.classid = 'pg_type'::regclass and e.objid = t.oid)
  union all
  select 4, c.oid::bigint, format('create sequence if not exists %s as %s increment %s minvalue %s maxvalue %s start %s%s;',
         c.navn, format_type(s.seqtypid, null), s.seqincrement, s.seqmin, s.seqmax, s.seqstart,
         case when s.seqcycle then ' cycle' else '' end)
    from q c join pg_sequence s on s.seqrelid = c.oid
   where c.relkind = 'S' and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'i')
  union all
  select 5, t.oid::bigint, format('create table if not exists %s (%s)%s;', t.navn,
         coalesce((select string_agg(format('%I %s%s%s', a.attname, format_type(a.atttypid, a.atttypmod),
                     case when a.attidentity = 'a' then ' generated always as identity'
                          when a.attidentity = 'd' then ' generated by default as identity'
                          when a.attgenerated = 's' then ' generated always as (' || pg_get_expr(ad.adbin, ad.adrelid) || ') stored'
                          else '' end,
                     case when a.attnotnull then ' not null' else '' end), ', ' order by a.attnum)
                     from pg_attribute a
                     left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
                    where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped), ''),
         case when t.relkind = 'p' then ' partition by ' || pg_get_partkeydef(t.oid) else '' end)
    from q t
   where t.relkind in ('r', 'p') and not exists (select 1 from pg_inherits i where i.inhrelid = t.oid)
  union all
  select 6, p.oid::bigint, pg_get_functiondef(p.oid) || ';' from f p
  union all
  select 7, a.attrelid::bigint, format('alter table %s alter column %I set default %s;', t.navn, a.attname,
         pg_get_expr(ad.adbin, ad.adrelid))
    from q t join pg_attribute a on a.attrelid = t.oid
    join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
   where t.relkind in ('r', 'p') and a.attgenerated = '' and a.attidentity = '' and not a.attisdropped
  union all
  select 8, v.oid::bigint,
         case when v.relkind = 'v' then
           format('create or replace view %s%s as %s', v.navn,
                  case when v.reloptions is not null then ' with (' || array_to_string(v.reloptions, ', ') || ')' else '' end,
                  pg_get_viewdef(v.oid))
         else format('create materialized view if not exists %s as %s with no data;', v.navn,
                     rtrim(rtrim(pg_get_viewdef(v.oid)), ';'))
         end
    from q v where v.relkind in ('v', 'm')
  union all
  select case when con.contype = 'f' then 10 else 9 end, con.oid::bigint,
         format('alter table %s add constraint %I %s;', t.navn, con.conname, pg_get_constraintdef(con.oid))
    from pg_constraint con join q t on t.oid = con.conrelid
   where con.contype in ('p', 'u', 'c', 'x', 'f') and con.conislocal
  union all
  select 11, i.indexrelid::bigint, pg_get_indexdef(i.indexrelid) || ';'
    from pg_index i join q t on t.oid = i.indrelid
   where not exists (select 1 from pg_constraint c where c.conindid = i.indexrelid and c.contype in ('p', 'u', 'x'))
  union all
  select 12, tg.oid::bigint, pg_get_triggerdef(tg.oid) || ';'
    from pg_trigger tg join pg_class c on c.oid = tg.tgrelid join pg_namespace n on n.oid = c.relnamespace
   where not tg.tgisinternal
     and (c.oid in (select oid from q) or (n.nspname, c.relname) in (('auth', 'users'), ('storage', 'objects'), ('storage', 'buckets')))
     and not exists (select 1 from ext e where e.classid = 'pg_trigger'::regclass and e.objid = tg.oid)
  union all
  select 13, t.oid::bigint, format('alter table %s enable row level security;', t.navn) from q t where t.relrowsecurity
  union all
  select 13, t.oid::bigint, format('alter table %s force row level security;', t.navn) from q t where t.relforcerowsecurity
  union all
  select 14, 0, format('create policy %I on %I.%I as %s for %s to %s%s%s;', pol.policyname, pol.schemaname, pol.tablename,
         lower(pol.permissive), lower(pol.cmd),
         (select string_agg(case when r = 'public' then 'public' else quote_ident(r) end, ', ') from unnest(pol.roles) r),
         coalesce(' using (' || pol.qual || ')', ''), coalesce(' with check (' || pol.with_check || ')', ''))
    from pg_policies pol
   where pol.schemaname in (select nspname from sk)
      or (pol.schemaname = 'storage' and pol.tablename in ('objects', 'buckets'))
  union all
  select 15, t.oid::bigint, format('revoke all on %s from anon, authenticated, service_role;', t.navn)
    from q t where t.relkind in ('r', 'p', 'v', 'm')
  union all
  select 16, t.oid::bigint, format('grant %s on %s to %I;', string_agg(distinct x.privilege_type, ', '), t.navn, r.rolname)
    from q t cross join lateral aclexplode(t.relacl) x join pg_roles r on r.oid = x.grantee
   where r.rolname in ('anon', 'authenticated', 'service_role') and t.relkind in ('r', 'p', 'v', 'm')
   group by t.oid, t.navn, r.rolname
  union all
  select 16, t.oid::bigint, format('grant %s (%I) on %s to %I;', x.privilege_type, a.attname, t.navn, r.rolname)
    from q t join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped and a.attacl is not null
    cross join lateral aclexplode(a.attacl) x join pg_roles r on r.oid = x.grantee
   where r.rolname in ('anon', 'authenticated', 'service_role')
  union all
  select 15, p.oid::bigint, format('revoke execute on function %I.%I(%s) from public, anon, authenticated;',
         p.nspname, p.proname, pg_get_function_identity_arguments(p.oid))
    from f p
  union all
  select 16, p.oid::bigint, format('grant execute on function %I.%I(%s) to %s;', p.nspname, p.proname,
         pg_get_function_identity_arguments(p.oid),
         case when x.grantee = 0 then 'public' else quote_ident(r.rolname) end)
    from f p cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
    left join pg_roles r on r.oid = x.grantee
   where x.privilege_type = 'EXECUTE' and (x.grantee = 0 or r.rolname in ('anon', 'authenticated', 'service_role'))
  union all
  select 16, n.oid::bigint, format('grant usage on schema %I to %I;', n.nspname, r.rolname)
    from pg_namespace n cross join lateral aclexplode(n.nspacl) x join pg_roles r on r.oid = x.grantee
   where n.oid in (select oid from sk) and x.privilege_type = 'USAGE'
     and r.rolname in ('anon', 'authenticated', 'service_role')
) alt
order by fase, nr, sql`

const id = (s) => `"${String(s).replace(/"/g, '""')}"`
export const tabellnavn = (skjema, tabell) => `${id(skjema)}.${id(tabell)}`

/**
 * Én spørring som henter flere tabeller, hver i sin egen kolonne som tekst.
 * Tekst og ikke JSON: da kommer tall som numeric(20,4) tilbake tegn for tegn,
 * i stedet for å gå gjennom JavaScript sine flyttall på veien.
 */
export function dataSql(tabeller) {
  return 'select ' + tabeller
    .map((t, i) => `(select coalesce(json_agg(x), '[]'::json) from ${tabellnavn(t.skjema, t.tabell)} x)::text as k${i}`)
    .join(',\n       ')
}

export function sideSql(t, grense, forskyvning) {
  return `select coalesce(json_agg(x), '[]'::json)::text as k0 from (select * from ${tabellnavn(t.skjema, t.tabell)} order by ctid limit ${grense} offset ${forskyvning}) x`
}

/**
 * Deler tabellene i grupper som hentes i ett kall hver. Management-API-et har en
 * grense på antall kall i minuttet, og navet alene har over 150 tabeller.
 * Store tabeller hentes i sider for seg.
 */
export function grupper(tabeller, { maksByte = 4 * 1024 * 1024, maksAntall = 40, stor = 8 * 1024 * 1024 } = {}) {
  const sma = []
  const store = []
  for (const t of tabeller) (Number(t.storrelse) > stor ? store : sma).push(t)
  const ut = []
  let gruppe = []
  let sum = 0
  for (const t of sma) {
    const s = Number(t.storrelse) || 0
    if (gruppe.length && (sum + s > maksByte || gruppe.length >= maksAntall)) {
      ut.push(gruppe)
      gruppe = []
      sum = 0
    }
    gruppe.push(t)
    sum += s
  }
  if (gruppe.length) ut.push(gruppe)
  return { grupper: ut, store }
}

-- Vakta: feil fra serverne, nedetid og varsel i Innboks.
--
-- 0041 samlet feil fra nettleseren, men tre ting manglet (gjennomgangen
-- 16.12.2026): feil på serveren ble ikke fanget noe sted, ingen ble varslet,
-- og driftsstatus ble bare målt én gang i døgnet.
--
--   * klientfeil får en side: nettleser, server (appenes egen serverkode,
--     meldt med en nøkkel per app) eller database (Supabase-loggene og
--     pg_net, hentet av vakta).
--   * feilnokler: én nøkkel per app for /api/feil/server, lagret som hash.
--     Appen bestemmes av nøkkelen, ikke av noe avsenderen sier om seg selv.
--   * nedetid: én rad per gang en app ikke svarer, åpen til den svarer igjen.
--   * Triggere legger nye feil, nedetid og mislykkede sikkerhetskopier i
--     utboksen til Innboks (kilde adminbord), og en daglig jobb melder fra
--     når siste vellykkede kopi er mer enn åtte døgn gammel.
--   * pg_cron kaller /api/vakt hvert kvarter. Ikke en Vercel-cron: Hobby
--     gir én i døgnet, og den brukes av statusmålingen.

-- ── klientfeil får side og kan telle flere på én gang ─────────────────

alter table public.klientfeil
  add column if not exists side text not null default 'nettleser'
    check (side in ('nettleser', 'server', 'database'));

drop function if exists public.registrer_klientfeil(text, text, text, text, text, text, text);

create or replace function public.registrer_klientfeil(
  p_app text, p_fingeravtrykk text, p_melding text, p_kilde text,
  p_stakk text, p_sti text, p_nettleser text,
  p_side text default 'nettleser', p_antall integer default 1
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Et tak per app og døgn på NYE feil. En side som kaster med tilfeldig
  -- tekst i meldingen kunne ellers fylt tabellen med unike rader.
  if not exists (select 1 from klientfeil where app = p_app and fingeravtrykk = p_fingeravtrykk)
     and (select count(*) from klientfeil where app = p_app and forste > now() - interval '1 day') >= 200 then
    return;
  end if;

  insert into klientfeil (app, fingeravtrykk, melding, kilde, stakk, sti, nettleser, side, antall)
  values (p_app, p_fingeravtrykk, p_melding, p_kilde, p_stakk, p_sti, p_nettleser, p_side,
          greatest(1, least(coalesce(p_antall, 1), 100000)))
  on conflict (app, fingeravtrykk) do update
    set antall = klientfeil.antall + greatest(1, least(coalesce(p_antall, 1), 100000)),
        siste = now(),
        sti = excluded.sti,
        nettleser = excluded.nettleser,
        stakk = coalesce(excluded.stakk, klientfeil.stakk);

  -- Gamle feil ryddes underveis, så tabellen ikke trenger en egen jobb.
  delete from klientfeil where siste < now() - interval '90 days';
end;
$$;

revoke all on function public.registrer_klientfeil(text, text, text, text, text, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.registrer_klientfeil(text, text, text, text, text, text, text, text, integer) to service_role;

-- ── nøkler for serverfeil ─────────────────────────────────────────────

create table if not exists public.feilnokler (
  app text primary key check (app ~ '^[a-z0-9-]{2,40}$'),
  nokkel_hash text not null unique check (nokkel_hash ~ '^[0-9a-f]{64}$'),
  opprettet timestamptz not null default now()
);

-- Ingen policy: bare service-rollen (adminbordets route) skal kunne lese
-- hashene, og den går forbi radsikkerheten.
alter table public.feilnokler enable row level security;
revoke all on public.feilnokler from anon, authenticated;

-- ── nedetid ───────────────────────────────────────────────────────────

create table if not exists public.nedetid (
  id bigint generated always as identity primary key,
  app text not null check (app ~ '^[a-z0-9-]{2,40}$'),
  adresse text not null,
  start timestamptz not null default now(),
  slutt timestamptz,
  melding text check (length(melding) <= 300)
);

-- Høyst én åpen nedetid per app. Vakta kan da trygt prøve å åpne en ny
-- hver gang appen ikke svarer.
create unique index if not exists nedetid_en_aapen on public.nedetid (app) where slutt is null;
create index if not exists nedetid_start on public.nedetid (start desc);

alter table public.nedetid enable row level security;
drop policy if exists "admin ser nedetid" on public.nedetid;
create policy "admin ser nedetid" on public.nedetid
  for select to authenticated using (public.er_admin());
revoke all on public.nedetid from anon, authenticated;
grant select on public.nedetid to authenticated;

-- ── varsel i Innboks ──────────────────────────────────────────────────
--
-- Samme mønster som kildene i innboks/kilder: utboksen i innboks_ut, og en
-- feil i varslingen får aldri stoppe det som utløste den.

create or replace function public.innboks_klientfeil()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    -- Høyst ti nye feilsaker i døgnet. Går noe galt overalt samtidig, er ti
    -- saker nok til å se det, og resten står på siden Feil.
    if (select count(*) from innboks_ut.sak
         where kilde = 'adminbord' and nokkel like 'feil:%' and opprettet > now() - interval '1 day') >= 10 then
      return null;
    end if;
    perform innboks_ut.ny('adminbord', 'feil:' || new.id, jsonb_build_object(
      'type', 'feil',
      'typenavn', 'Feil i en app',
      'tittel', left(new.app || ': ' || new.melding, 200),
      'status', 'ny',
      'status_tekst', 'Ny feil',
      'krever_handling', true,
      'frist_min', 4320,
      'felter', innboks_ut.felter(
        'App', new.app,
        'Hvor', case new.side when 'server' then 'På serveren' when 'database' then 'I databasen' else 'I nettleseren' end,
        'Side', new.sti,
        'Fil', new.kilde),
      'lenke', 'https://hauge-maskin-adminbord.vercel.app/feil'));
  exception when others then
    raise warning 'Innboks: feilen kom ikke i utboksen: %', sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists innboks_klientfeil on public.klientfeil;
create trigger innboks_klientfeil after insert on public.klientfeil
  for each row execute function public.innboks_klientfeil();

create or replace function public.innboks_nedetid()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
begin
  begin
    v := jsonb_build_object(
      'type', 'nedetid',
      'typenavn', 'App nede',
      'tittel', left(new.app || ' svarer ikke', 200),
      'krever_handling', true,
      'frist_min', 60,
      'felter', innboks_ut.felter(
        'Adresse', new.adresse,
        'Nede siden', to_char(new.start at time zone 'Europe/Oslo', 'DD.MM.YYYY HH24:MI'),
        'Feil', new.melding),
      'lenke', 'https://hauge-maskin-adminbord.vercel.app/feil');
    if tg_op = 'INSERT' then
      perform innboks_ut.ny('adminbord', 'nede:' || new.id, v || jsonb_build_object('status', 'ny', 'status_tekst', 'Nede'));
    elsif old.slutt is null and new.slutt is not null then
      perform innboks_ut.oppdater('adminbord', 'nede:' || new.id, v || jsonb_build_object(
        'status', 'ferdig',
        'status_tekst', 'Oppe igjen ' || to_char(new.slutt at time zone 'Europe/Oslo', 'HH24:MI')));
    end if;
  exception when others then
    raise warning 'Innboks: nedetiden kom ikke i utboksen: %', sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists innboks_nedetid on public.nedetid;
create trigger innboks_nedetid after insert or update of slutt on public.nedetid
  for each row execute function public.innboks_nedetid();

create or replace function public.innboks_sikkerhetskopi()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    if new.status in ('feil', 'delvis') and old.status is distinct from new.status then
      perform innboks_ut.ny('adminbord', 'kopi:' || new.id, jsonb_build_object(
        'type', 'sikkerhetskopi',
        'typenavn', 'Sikkerhetskopi',
        'tittel', case new.status when 'feil' then 'Sikkerhetskopien feilet' else 'Sikkerhetskopien ble ikke komplett' end,
        'status', 'ny',
        'status_tekst', case new.status when 'feil' then 'Feilet' else 'Delvis' end,
        'krever_handling', true,
        'frist_min', 1440,
        'felter', innboks_ut.felter('Maskin', new.maskin, 'Melding', left(new.melding, 500)),
        'lenke', 'https://hauge-maskin-adminbord.vercel.app/sikkerhetskopi'));
    elsif new.status = 'ok' and old.status is distinct from new.status then
      -- En vellykket kopi lukker varselet om at kopien er for gammel.
      perform innboks_ut.oppdater('adminbord', 'kopi:gammel', jsonb_build_object(
        'type', 'sikkerhetskopi', 'typenavn', 'Sikkerhetskopi',
        'tittel', 'Sikkerhetskopien er for gammel',
        'status', 'ferdig', 'status_tekst', 'Ny kopi tatt',
        'lenke', 'https://hauge-maskin-adminbord.vercel.app/sikkerhetskopi'))
      where exists (select 1 from innboks_ut.sak where kilde = 'adminbord' and nokkel = 'kopi:gammel' and aapen);
    end if;
  exception when others then
    raise warning 'Innboks: sikkerhetskopien kom ikke i utboksen: %', sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists innboks_sikkerhetskopi on public.sikkerhetskopier;
create trigger innboks_sikkerhetskopi after update of status on public.sikkerhetskopier
  for each row execute function public.innboks_sikkerhetskopi();

-- Kopien kjører på PC-en. Står den av en søndag, kommer ingen feil, bare
-- ingen kopi. Derfor en egen sjekk på alderen, fra navet og ikke fra PC-en.
create or replace function public.sjekk_kopialder()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_siste timestamptz;
begin
  select max(ferdig) into v_siste from public.sikkerhetskopier where status in ('ok', 'delvis');
  if v_siste is not null and v_siste > now() - interval '8 days' then return; end if;
  if exists (select 1 from innboks_ut.sak where kilde = 'adminbord' and nokkel = 'kopi:gammel' and aapen) then return; end if;
  perform innboks_ut.ny('adminbord', 'kopi:gammel', jsonb_build_object(
    'type', 'sikkerhetskopi',
    'typenavn', 'Sikkerhetskopi',
    'tittel', 'Sikkerhetskopien er for gammel',
    'status', 'ny',
    'status_tekst', case when v_siste is null then 'Aldri tatt' else 'Over åtte døgn' end,
    'krever_handling', true,
    'frist_min', 1440,
    'felter', innboks_ut.felter('Siste vellykkede',
      coalesce(to_char(v_siste at time zone 'Europe/Oslo', 'DD.MM.YYYY HH24:MI'), 'Ingen')),
    'lenke', 'https://hauge-maskin-adminbord.vercel.app/sikkerhetskopi'));
end $$;

revoke all on function public.innboks_klientfeil() from public, anon, authenticated;
revoke all on function public.innboks_nedetid() from public, anon, authenticated;
revoke all on function public.innboks_sikkerhetskopi() from public, anon, authenticated;
revoke all on function public.sjekk_kopialder() from public, anon, authenticated;

-- ── jobbene ───────────────────────────────────────────────────────────

select cron.unschedule('kopialder')
where exists (select 1 from cron.job where jobname = 'kopialder');
-- 07:05 UTC: etter at en søndagskopi kl. 03 norsk tid er ferdig.
select cron.schedule('kopialder', '5 7 * * *', $$ select public.sjekk_kopialder(); $$);

-- Adressen og nøkkelen i Vault, som prosjektsynken (0021). Nøkkelen er
-- VAKT_NOKKEL på Vercel. Uten dem gjør jobben ingenting.
select cron.unschedule('vakt')
where exists (select 1 from cron.job where jobname = 'vakt');
select cron.schedule(
  'vakt',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'vakt_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'vakt_nokkel')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000)
  where exists (select 1 from vault.decrypted_secrets where name = 'vakt_url')
    and exists (select 1 from vault.decrypted_secrets where name = 'vakt_nokkel');
  $$
);

-- ═══════════════════════════════════════════════════════════
-- Vern av navet mot en eier uten Techauge-tilgang
--
-- En sikkerhetsgjennomgang fant tre veier rundt radsikkerheten på
-- techauge_*-tabellene, alle for en eier av adminbordet:
--
--  1. «eier endrer systemer» gjelder alle kolonner. En eier kunne sette
--     supabase_url på brøytesystemet (som er navet) til sin egen server og
--     åpne /brukere: lagFremmedKlient sender da service role-nøkkelen dit.
--     Med den nøkkelen gjelder ingen policy. Nå må URL-en være den som
--     hører til prosjektreferansen, og appen bygger den selv i tillegg.
--
--  2. 0036 vernet bare techauge-kolonnen. Resten av raden til en
--     Techauge-konto kunne en eier endre: aktiv = false låser personen ute
--     for godt, siden bare en aktiv eier kan slå den på igjen. Nå verner
--     triggeren hele raden. Personen selv og service role (auth.uid() null:
--     passordbytte, SQL-konsollen) slipper gjennom som før.
--
--  3. er_techauge() så ikke på ma_bytte_passord. Et passord en annen har
--     satt, ga full tilgang direkte mot PostgREST, selv om appene sendte
--     personen til passordbytte først.
-- ═══════════════════════════════════════════════════════════

-- ── 1 ──
alter table public.systemer
  drop constraint if exists systemer_url_fra_ref,
  add constraint systemer_url_fra_ref check (
    supabase_url is null
    or (
      supabase_prosjekt_ref ~ '^[a-z0-9]{20}$'
      and supabase_url = 'https://' || supabase_prosjekt_ref || '.supabase.co'
    )
  );

-- ── 2 ──
create or replace function public.vern_techauge_flagg()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is not null
     and auth.uid() is distinct from old.id
     and (old.techauge or new.techauge is distinct from old.techauge or new.id is distinct from old.id)
     and not public.er_techauge() then
    raise exception 'Bare en med Techauge-tilgang kan endre en Techauge-konto'
      using errcode = 'insufficient_privilege';
  end if;
  -- Den som har Techauge, kan ikke gi seg det selv heller.
  if auth.uid() is not null
     and auth.uid() = old.id
     and new.techauge and not old.techauge then
    raise exception 'Techauge-tilgang gis av en annen som har den'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

drop trigger if exists vern_techauge_flagg on public.admin_brukere;
create trigger vern_techauge_flagg
  before update on public.admin_brukere
  for each row execute function public.vern_techauge_flagg();

-- ── 3 ──
create or replace function public.er_techauge()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.admin_brukere
    where id = auth.uid() and aktiv and techauge and not ma_bytte_passord
  );
$$;

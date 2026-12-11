-- ═══════════════════════════════════════════════════════════
-- Techauge: kunder, leads, leveranser, avtaler og fakturaer
--
-- Techauge-adminsiden (repoet techauge-admin) er en egen app, men bruker
-- denne databasen. Grunnen er gjøremålene: de skal være én liste, som
-- vises både her og der. To databaser ville krevd synk mellom dem, og en
-- synk som feiler gir to lister som sier hver sin ting.
--
-- Hauge Maskin er selv en av kundene til Techauge. Derfor ser bare admins
-- med `techauge = true` noe av dette. Det er Techauge sin kundeliste og
-- økonomi, og den skal ikke stå åpen for alle som drifter Hauge Maskin.
-- ═══════════════════════════════════════════════════════════

alter table public.admin_brukere
  add column if not exists techauge boolean not null default false;

-- Samme form som er_admin(): security definer for å slippe forbi
-- policyen på admin_brukere uten å gå i ring.
create or replace function public.er_techauge()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.admin_brukere
    where id = auth.uid() and aktiv and techauge
  );
$$;

-- ── Kunder og leads ─────────────────────────────────────────
-- Ett register for begge. En lead som sier ja, er samme bedrift med samme
-- kontaktperson og samme notater, og skal ikke flyttes over i en annen
-- tabell der historikken blir liggende igjen.
create table if not exists public.techauge_kunder (
  id uuid primary key default gen_random_uuid(),
  navn text not null check (length(btrim(navn)) between 1 and 200),
  orgnr text check (orgnr is null or orgnr ~ '^[0-9]{9}$'),
  -- Rekkefølgen er løpet en kunde går: lead → dialog → tilbud → kunde.
  -- «pause» og «tidligere» er kunder som har vært kunder; «tapt» er leads
  -- som sa nei, og står igjen så de ikke blir kontaktet på nytt i blinde.
  status text not null default 'lead'
    check (status in ('lead', 'dialog', 'tilbud', 'kunde', 'pause', 'tidligere', 'tapt')),
  kontaktperson text check (kontaktperson is null or length(kontaktperson) <= 200),
  epost text check (epost is null or length(epost) <= 200),
  telefon text check (telefon is null or length(telefon) <= 40),
  nettside text check (nettside is null or length(nettside) <= 300),
  sted text check (sted is null or length(sted) <= 100),
  -- Hvor leaden kom fra: «tips fra X», «messe», «ringte selv».
  kilde text check (kilde is null or length(kilde) <= 200),
  -- Anslått verdi i kroner, eks. mva. Bare for leads, til å prioritere.
  anslatt_verdi numeric(12, 2) check (anslatt_verdi is null or anslatt_verdi >= 0),
  -- Det ene som skal skje nå, og når. Et fritt notat sier hva som har
  -- skjedd; dette sier hva som er neste, og det er det som glemmes.
  neste_steg text check (neste_steg is null or length(neste_steg) <= 300),
  neste_steg_dato date,
  notat text check (notat is null or length(notat) <= 8000),
  opprettet timestamptz not null default now(),
  endret timestamptz not null default now()
);

create unique index if not exists techauge_kunder_navn_unik
  on public.techauge_kunder (lower(navn));
create index if not exists techauge_kunder_status_idx
  on public.techauge_kunder (status);

drop trigger if exists techauge_kunder_endret on public.techauge_kunder;
create trigger techauge_kunder_endret
  before update on public.techauge_kunder
  for each row execute function public.sett_endret();

-- ── Leveranser: nettsider, apper og systemer ────────────────
-- «Hvilken side er for hvilken kunde». Et system som alt står i
-- systemregisteret kobles med system_id, og da hentes adresse, repo og
-- driftsstatus derfra i stedet for å skrives inn to ganger og drive fra
-- hverandre.
create table if not exists public.techauge_leveranser (
  id uuid primary key default gen_random_uuid(),
  kunde_id uuid not null references public.techauge_kunder (id) on delete cascade,
  navn text not null check (length(btrim(navn)) between 1 and 200),
  type text not null default 'nettside'
    check (type in ('nettside', 'nettbutikk', 'app', 'system', 'annet')),
  status text not null default 'i_drift'
    check (status in ('planlagt', 'under_arbeid', 'i_drift', 'pause', 'avviklet')),
  adresse text check (adresse is null or length(adresse) <= 300),
  -- Dobbelt opp med det som står i systemregisteret, med vilje: de fleste
  -- kundesider står ikke der, og trenger det ikke.
  github_repo text check (github_repo is null or length(github_repo) <= 200),
  vercel_prosjekt text check (vercel_prosjekt is null or length(vercel_prosjekt) <= 200),
  supabase_ref text check (supabase_ref is null or length(supabase_ref) <= 40),
  domene_fornyes date,
  system_id uuid references public.systemer (id) on delete set null,
  notat text check (notat is null or length(notat) <= 4000),
  opprettet timestamptz not null default now(),
  endret timestamptz not null default now()
);

create index if not exists techauge_leveranser_kunde_idx on public.techauge_leveranser (kunde_id);

drop trigger if exists techauge_leveranser_endret on public.techauge_leveranser;
create trigger techauge_leveranser_endret
  before update on public.techauge_leveranser
  for each row execute function public.sett_endret();

-- ── Avtaler: hva kunden betaler for ─────────────────────────
create table if not exists public.techauge_avtaler (
  id uuid primary key default gen_random_uuid(),
  kunde_id uuid not null references public.techauge_kunder (id) on delete cascade,
  leveranse_id uuid references public.techauge_leveranser (id) on delete set null,
  beskrivelse text not null check (length(btrim(beskrivelse)) between 1 and 300),
  -- maaned og aar gir løpende inntekt; timer og fastpris gjør ikke det,
  -- og telles ikke med i månedsinntekten.
  type text not null default 'maaned'
    check (type in ('maaned', 'aar', 'timer', 'fastpris')),
  -- Kroner eks. mva. For timer er det timeprisen.
  belop numeric(12, 2) not null check (belop >= 0),
  start date not null default current_date,
  -- Null = løper til den sies opp.
  slutt date,
  notat text check (notat is null or length(notat) <= 4000),
  opprettet timestamptz not null default now(),
  endret timestamptz not null default now(),
  check (slutt is null or slutt >= start)
);

create index if not exists techauge_avtaler_kunde_idx on public.techauge_avtaler (kunde_id);

drop trigger if exists techauge_avtaler_endret on public.techauge_avtaler;
create trigger techauge_avtaler_endret
  before update on public.techauge_avtaler
  for each row execute function public.sett_endret();

-- ── Fakturaer ───────────────────────────────────────────────
-- Ikke et regnskap. Fakturaen lages i regnskapsprogrammet; her står den
-- for å se hva som er sendt hvem, og hva som ikke er betalt.
create table if not exists public.techauge_fakturaer (
  id uuid primary key default gen_random_uuid(),
  kunde_id uuid not null references public.techauge_kunder (id) on delete cascade,
  avtale_id uuid references public.techauge_avtaler (id) on delete set null,
  nummer text check (nummer is null or length(nummer) <= 40),
  beskrivelse text not null check (length(btrim(beskrivelse)) between 1 and 300),
  belop numeric(12, 2) not null check (belop >= 0),
  dato date not null default current_date,
  forfall date,
  -- Dato framfor boolsk, som `gjort` på gjøremål: når den ble betalt er
  -- det man lurer på etterpå.
  betalt date,
  opprettet timestamptz not null default now(),
  endret timestamptz not null default now()
);

create index if not exists techauge_fakturaer_kunde_idx on public.techauge_fakturaer (kunde_id);

drop trigger if exists techauge_fakturaer_endret on public.techauge_fakturaer;
create trigger techauge_fakturaer_endret
  before update on public.techauge_fakturaer
  for each row execute function public.sett_endret();

-- ── Tilgang ─────────────────────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array['techauge_kunder', 'techauge_leveranser', 'techauge_avtaler', 'techauge_fakturaer']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "techauge leser" on public.%I', t);
    execute format('create policy "techauge leser" on public.%I for select using (public.er_techauge())', t);
    execute format('drop policy if exists "techauge skriver" on public.%I', t);
    execute format('create policy "techauge skriver" on public.%I for insert with check (public.er_techauge())', t);
    execute format('drop policy if exists "techauge endrer" on public.%I', t);
    execute format('create policy "techauge endrer" on public.%I for update using (public.er_techauge()) with check (public.er_techauge())', t);
    execute format('drop policy if exists "techauge sletter" on public.%I', t);
    execute format('create policy "techauge sletter" on public.%I for delete using (public.er_techauge())', t);
  end loop;
end
$$;

-- ── Gjøremål: felles liste for begge firmaene ───────────────
-- Samme tabell, så et gjøremål lagt inn i Techauge-appen også står i
-- adminbordet, og omvendt. `firma` skiller dem i visningen; kunde_id er
-- valgfri, fordi «lag nytt tilbudsoppsett» er Techauge uten å være noen
-- bestemt kunde.
alter table public.gjoremal
  add column if not exists firma text not null default 'hauge_maskin'
    check (firma in ('hauge_maskin', 'techauge')),
  add column if not exists kunde_id uuid references public.techauge_kunder (id) on delete set null;

create index if not exists gjoremal_kunde_idx on public.gjoremal (kunde_id) where kunde_id is not null;

-- Et gjøremål kan bare kobles til en kunde av noen som ser kundelista.
-- Uten dette kunne en drift-admin gjettet en kunde-id og knyttet sitt
-- gjøremål til den; fremmednøkkelen sjekker ikke radsikkerheten.
drop policy if exists "admin skriver egne gjoremal" on public.gjoremal;
create policy "admin skriver egne gjoremal"
  on public.gjoremal for insert
  with check (eier = auth.uid() and public.er_admin() and (kunde_id is null or public.er_techauge()));

drop policy if exists "admin endrer egne gjoremal" on public.gjoremal;
create policy "admin endrer egne gjoremal"
  on public.gjoremal for update
  using (eier = auth.uid() and public.er_admin())
  with check (eier = auth.uid() and (kunde_id is null or public.er_techauge()));

-- ═══════════════════════════════════════════════════════════
-- Techauge: strammere regler etter gjennomgang
--
-- Kritikere fra regnskap, database, salg og personvern gikk gjennom
-- 0034–0037. Dette er det som holdt:
--
--  1. Å slette en kunde tok med seg fakturaene og avtalene. Sendte
--     fakturaer er historikk som skal stemme med regnskapet; en kunde
--     med fakturaer settes til «tidligere» i stedet.
--  2. En faktura kunne peke på en annen kundes avtale, og en avtale på
--     en annen kundes leveranse. Nå må de høre til samme kunde.
--  3. Samme fakturanummer kunne registreres to ganger og telle dobbelt.
--  4. Statusloggen kunne skrives, endres og slettes fra klienten, og
--     «hvem skrev det» kunne settes til en annen.
--  5. Policyene kalte er_techauge() én gang per rad.
--  6. «Sist kontakt» ble regnet fra de 2000 nyeste radene og ville stille
--     gitt feil svar når historikken vokste.
--  7. Tilbud hadde ingen dato, tapte leads ingen årsak, og fakturaer
--     ingen periode eller purring.
--  8. «Gjort» på neste steg var tre kall som kunne gå halvveis.
-- ═══════════════════════════════════════════════════════════

-- ── 1. Fakturaer og avtaler overlever ikke en sletting i blinde ──
alter table public.techauge_fakturaer
  drop constraint if exists techauge_fakturaer_kunde_id_fkey,
  add constraint techauge_fakturaer_kunde_id_fkey foreign key (kunde_id)
    references public.techauge_kunder (id) on delete restrict;
alter table public.techauge_avtaler
  drop constraint if exists techauge_avtaler_kunde_id_fkey,
  add constraint techauge_avtaler_kunde_id_fkey foreign key (kunde_id)
    references public.techauge_kunder (id) on delete restrict;

-- ── 2. Samme kunde hele veien ──
-- Sammensatte nøkler: (avtale_id, kunde_id) må finnes som (id, kunde_id).
-- «set null (kolonne)» (PG15+) nuller bare avtalen, ikke kunden.
alter table public.techauge_avtaler
  drop constraint if exists techauge_avtaler_id_kunde,
  add constraint techauge_avtaler_id_kunde unique (id, kunde_id);
alter table public.techauge_leveranser
  drop constraint if exists techauge_leveranser_id_kunde,
  add constraint techauge_leveranser_id_kunde unique (id, kunde_id);

alter table public.techauge_fakturaer
  drop constraint if exists techauge_fakturaer_avtale_id_fkey,
  drop constraint if exists techauge_fakturaer_avtale_samme_kunde,
  add constraint techauge_fakturaer_avtale_samme_kunde foreign key (avtale_id, kunde_id)
    references public.techauge_avtaler (id, kunde_id) on delete set null (avtale_id);
alter table public.techauge_avtaler
  drop constraint if exists techauge_avtaler_leveranse_id_fkey,
  drop constraint if exists techauge_avtaler_leveranse_samme_kunde,
  add constraint techauge_avtaler_leveranse_samme_kunde foreign key (leveranse_id, kunde_id)
    references public.techauge_leveranser (id, kunde_id) on delete set null (leveranse_id);

-- Et gjøremål med Techauge-kunde er et Techauge-gjøremål, også når det
-- skrives fra adminbordet.
alter table public.gjoremal
  drop constraint if exists gjoremal_kunde_er_techauge,
  add constraint gjoremal_kunde_er_techauge check (kunde_id is null or firma = 'techauge');

-- ── 3. Ett fakturanummer, én faktura ──
create unique index if not exists techauge_fakturaer_nummer_unik
  on public.techauge_fakturaer (lower(btrim(nummer))) where nummer is not null;

-- ── 7. Felt som manglet ──
alter table public.techauge_kunder
  -- Settes av databasen når kunden flyttes til «tilbud» (se under).
  add column if not exists tilbud_sendt date,
  add column if not exists tapt_arsak text;
alter table public.techauge_kunder
  drop constraint if exists techauge_kunder_tapt_arsak_sjekk,
  add constraint techauge_kunder_tapt_arsak_sjekk
    check (tapt_arsak is null or tapt_arsak in ('pris', 'timing', 'valgte_annen', 'ikke_behov', 'svarte_ikke', 'annet'));

alter table public.techauge_fakturaer
  -- Perioden fakturaen gjelder. Står uansett på fakturaen (bokføringsforskriften
  -- § 5-1-1), og er det «Å fakturere» skal sjekke mot: en forskuddsfaktura
  -- datert 25.11. for desember gjelder desember, ikke november.
  add column if not exists periode_fra date,
  add column if not exists periode_til date,
  add column if not exists purret date;
alter table public.techauge_fakturaer
  drop constraint if exists techauge_fakturaer_periode_sjekk,
  add constraint techauge_fakturaer_periode_sjekk
    check (periode_fra is null or periode_til is null or periode_til >= periode_fra);

create or replace function public.techauge_tilbud_dato()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'tilbud' and (tg_op = 'INSERT' or old.status is distinct from 'tilbud') then
    new.tilbud_sendt := coalesce(new.tilbud_sendt, (now() at time zone 'Europe/Oslo')::date);
    if tg_op = 'UPDATE' and old.tilbud_sendt is not null and new.tilbud_sendt = old.tilbud_sendt then
      -- Sendt på nytt: ny dato.
      new.tilbud_sendt := (now() at time zone 'Europe/Oslo')::date;
    end if;
  end if;
  if new.status <> 'tapt' then
    new.tapt_arsak := null;
  end if;
  return new;
end;
$$;

drop trigger if exists techauge_kunder_tilbud_dato on public.techauge_kunder;
create trigger techauge_kunder_tilbud_dato
  before insert or update of status on public.techauge_kunder
  for each row execute function public.techauge_tilbud_dato();

-- ── 4. Statusloggen er databasens, ikke klientens ──
alter table public.techauge_aktiviteter
  drop constraint if exists techauge_aktiviteter_statusform,
  add constraint techauge_aktiviteter_statusform
    check ((type = 'status') = (til_status is not null) and (type = 'status' or fra_status is null)),
  drop constraint if exists techauge_aktiviteter_statuskoder,
  add constraint techauge_aktiviteter_statuskoder check (
    (til_status is null or til_status in ('lead', 'dialog', 'tilbud', 'kunde', 'pause', 'tidligere', 'tapt'))
    and (fra_status is null or fra_status in ('lead', 'dialog', 'tilbud', 'kunde', 'pause', 'tidligere', 'tapt'))
  );

-- Triggeren må forbi insert-policyen under, som nekter type = 'status'.
alter function public.logg_techauge_status() security definer;

-- ── 5. Policyene, med er_techauge() regnet én gang per spørring ──
do $$
declare
  t text;
begin
  foreach t in array array['techauge_kunder', 'techauge_leveranser', 'techauge_avtaler', 'techauge_fakturaer']
  loop
    execute format('drop policy if exists "techauge leser" on public.%I', t);
    execute format('create policy "techauge leser" on public.%I for select using ((select public.er_techauge()))', t);
    execute format('drop policy if exists "techauge skriver" on public.%I', t);
    execute format('create policy "techauge skriver" on public.%I for insert with check ((select public.er_techauge()))', t);
    execute format('drop policy if exists "techauge endrer" on public.%I', t);
    execute format('create policy "techauge endrer" on public.%I for update using ((select public.er_techauge())) with check ((select public.er_techauge()))', t);
    execute format('drop policy if exists "techauge sletter" on public.%I', t);
    execute format('create policy "techauge sletter" on public.%I for delete using ((select public.er_techauge()))', t);
  end loop;
end
$$;

drop policy if exists "techauge leser" on public.techauge_aktiviteter;
create policy "techauge leser" on public.techauge_aktiviteter
  for select using ((select public.er_techauge()));
drop policy if exists "techauge skriver" on public.techauge_aktiviteter;
create policy "techauge skriver" on public.techauge_aktiviteter
  for insert with check (
    (select public.er_techauge()) and type <> 'status' and opprettet_av = (select auth.uid())
  );
drop policy if exists "techauge endrer" on public.techauge_aktiviteter;
create policy "techauge endrer" on public.techauge_aktiviteter
  for update using ((select public.er_techauge()) and type <> 'status')
  with check ((select public.er_techauge()) and type <> 'status' and opprettet_av = (select auth.uid()));
drop policy if exists "techauge sletter" on public.techauge_aktiviteter;
create policy "techauge sletter" on public.techauge_aktiviteter
  for delete using ((select public.er_techauge()) and type <> 'status');

-- ── 6. Sist kontakt per kunde, regnet i databasen ──
create index if not exists techauge_aktiviteter_kontakt_idx
  on public.techauge_aktiviteter (kunde_id, tidspunkt desc)
  where type in ('samtale', 'epost', 'mote');

-- security_invoker: viewet leser med den innloggedes rettigheter, så
-- radsikkerheten på tabellen gjelder også her.
create or replace view public.techauge_siste_kontakt
  with (security_invoker = true) as
  select kunde_id, max(tidspunkt) as tidspunkt
  from public.techauge_aktiviteter
  where type in ('samtale', 'epost', 'mote')
  group by kunde_id;

-- ── 8. «Gjort» i én transaksjon ──
-- Logger det som ble gjort og setter det neste steget, eller tømmer det.
-- Låser kunden, så to klikk ikke gir to rader. Kjører som den innloggede:
-- radsikkerheten avgjør, som for alt annet.
create or replace function public.techauge_fullfor_steg(
  p_kunde uuid,
  p_type text default 'notat',
  p_tekst text default null,
  p_neste text default null,
  p_neste_dato date default null
)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_steg text;
begin
  select neste_steg into v_steg from techauge_kunder where id = p_kunde for update;
  if not found then
    raise exception 'Fant ikke kunden' using errcode = 'no_data_found';
  end if;
  if coalesce(btrim(p_tekst), '') <> '' or v_steg is not null then
    insert into techauge_aktiviteter (kunde_id, type, tekst)
    values (
      p_kunde,
      p_type,
      case
        when coalesce(btrim(p_tekst), '') = '' then 'Gjort: ' || v_steg
        when v_steg is null then btrim(p_tekst)
        else btrim(p_tekst) || E'\n(Gjort: ' || v_steg || ')'
      end
    );
  end if;
  update techauge_kunder
     set neste_steg = nullif(btrim(coalesce(p_neste, '')), ''),
         neste_steg_dato = case when nullif(btrim(coalesce(p_neste, '')), '') is null then null else p_neste_dato end
   where id = p_kunde;
end;
$$;

revoke execute on function public.techauge_fullfor_steg(uuid, text, text, text, date) from public, anon;
grant execute on function public.techauge_fullfor_steg(uuid, text, text, text, date) to authenticated;

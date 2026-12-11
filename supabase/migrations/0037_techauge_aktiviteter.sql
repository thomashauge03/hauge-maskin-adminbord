-- ═══════════════════════════════════════════════════════════
-- Techauge: historikk per kunde
--
-- Kunden hadde bare ett notatfelt, og det ble skrevet over. Da sto det
-- ingen steder når man sist snakket med noen, eller hva som ble sagt.
-- Her blir hver samtale, e-post, møte og notat en egen rad, og hvert
-- statusbytte (lead → dialog → tilbud …) skrives inn av seg selv.
-- ═══════════════════════════════════════════════════════════

create table if not exists public.techauge_aktiviteter (
  id uuid primary key default gen_random_uuid(),
  kunde_id uuid not null references public.techauge_kunder (id) on delete cascade,
  type text not null default 'notat'
    check (type in ('samtale', 'epost', 'mote', 'notat', 'status')),
  tekst text check (tekst is null or length(tekst) <= 4000),
  -- Bare for type = status. Kodene, ikke teksten, så appen kan vise dem
  -- på sitt eget språk og telle tid i hvert steg.
  fra_status text,
  til_status text,
  -- Når det skjedde, som kan være før det ble skrevet inn.
  tidspunkt timestamptz not null default now(),
  opprettet_av uuid default auth.uid(),
  opprettet timestamptz not null default now(),
  check (type = 'status' or length(btrim(coalesce(tekst, ''))) > 0)
);

create index if not exists techauge_aktiviteter_kunde_idx
  on public.techauge_aktiviteter (kunde_id, tidspunkt desc);

alter table public.techauge_aktiviteter enable row level security;
drop policy if exists "techauge leser" on public.techauge_aktiviteter;
create policy "techauge leser" on public.techauge_aktiviteter for select using (public.er_techauge());
drop policy if exists "techauge skriver" on public.techauge_aktiviteter;
create policy "techauge skriver" on public.techauge_aktiviteter for insert with check (public.er_techauge());
drop policy if exists "techauge endrer" on public.techauge_aktiviteter;
create policy "techauge endrer" on public.techauge_aktiviteter for update using (public.er_techauge()) with check (public.er_techauge());
drop policy if exists "techauge sletter" on public.techauge_aktiviteter;
create policy "techauge sletter" on public.techauge_aktiviteter for delete using (public.er_techauge());

-- Statusbyttene skrives av databasen, ikke appen: da kommer de med uansett
-- hvor kunden flyttes fra, også fra SQL-konsollen.
create or replace function public.logg_techauge_status()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.techauge_aktiviteter (kunde_id, type, til_status)
    values (new.id, 'status', new.status);
  elsif new.status is distinct from old.status then
    insert into public.techauge_aktiviteter (kunde_id, type, fra_status, til_status)
    values (new.id, 'status', old.status, new.status);
  end if;
  return null;
end;
$$;

drop trigger if exists techauge_kunder_status_logg on public.techauge_kunder;
create trigger techauge_kunder_status_logg
  after insert or update of status on public.techauge_kunder
  for each row execute function public.logg_techauge_status();

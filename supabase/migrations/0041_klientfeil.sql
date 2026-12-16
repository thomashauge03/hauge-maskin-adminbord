-- Feil som skjer i nettleseren i en av appene, meldt til /api/feil i adminbordet.
--
-- Før denne fantes det ingen måte å vite at en app var i stykker hos en bruker:
-- React-løkka på innloggingen i tilbudssystemet sto i konsollen i ukevis.
--
-- Én rad per app og feil (fingeravtrykk), med teller. En feil som skjer i en
-- løkke tusen ganger blir én rad med antall 1000, ikke tusen rader. Skrives
-- bare gjennom registrer_klientfeil, som bare service-rollen (adminbordets
-- route) kan kalle; den åpne ruta sjekker opphav og fart først.

create table public.klientfeil (
  id bigint generated always as identity primary key,
  app text not null check (app ~ '^[a-z0-9-]{2,40}$'),
  fingeravtrykk text not null check (length(fingeravtrykk) = 64),
  melding text not null check (length(melding) <= 500),
  kilde text check (length(kilde) <= 300),
  stakk text check (length(stakk) <= 4000),
  sti text check (length(sti) <= 300),
  nettleser text check (length(nettleser) <= 120),
  antall integer not null default 1,
  forste timestamptz not null default now(),
  siste timestamptz not null default now(),
  unique (app, fingeravtrykk)
);

create index klientfeil_siste on public.klientfeil (siste desc);

alter table public.klientfeil enable row level security;

create policy "admin ser klientfeil" on public.klientfeil
  for select to authenticated using (public.er_admin());

revoke all on public.klientfeil from anon, authenticated;
grant select on public.klientfeil to authenticated;

create or replace function public.registrer_klientfeil(
  p_app text, p_fingeravtrykk text, p_melding text, p_kilde text,
  p_stakk text, p_sti text, p_nettleser text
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

  insert into klientfeil (app, fingeravtrykk, melding, kilde, stakk, sti, nettleser)
  values (p_app, p_fingeravtrykk, p_melding, p_kilde, p_stakk, p_sti, p_nettleser)
  on conflict (app, fingeravtrykk) do update
    set antall = klientfeil.antall + 1,
        siste = now(),
        sti = excluded.sti,
        nettleser = excluded.nettleser,
        stakk = coalesce(excluded.stakk, klientfeil.stakk);

  -- Gamle feil ryddes underveis, så tabellen ikke trenger en egen jobb.
  delete from klientfeil where siste < now() - interval '90 days';
end;
$$;

revoke all on function public.registrer_klientfeil(text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.registrer_klientfeil(text, text, text, text, text, text, text) to service_role;

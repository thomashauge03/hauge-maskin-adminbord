-- ═══════════════════════════════════════════════════════════
-- Sikkerhetskopier: én rad per kjøring av kopi/sikkerhetskopi.mjs.
--
-- Alle Supabase-prosjektene er på gratisplanen og har ingen kopier hos
-- Supabase. Kopien tas derfor på PC-en, en gang i uka (Oppgaveplanlegging
-- i Windows), og lagres der kryptert. Denne tabellen er bare kvitteringen,
-- så adminbordet kan si fra når en kopi har feilet eller ikke er tatt.
-- Selve dataene kommer aldri hit.
--
--   * Skrives bare med service role fra skriptet: ingen insert-, update- eller
--     delete-policy, som hendelseslogg (0001).
--   * prosjekter er et sammendrag per prosjekt: navn, ref, tabeller, rader,
--     filer, byte og eventuell feil. Ingen tabellinnhold.
--
-- Kjøres i SQL-editoren i navet. Kan kjøres flere ganger.
-- ═══════════════════════════════════════════════════════════

create table if not exists public.sikkerhetskopier (
  id bigint generated always as identity primary key,
  startet timestamptz not null default now(),
  ferdig timestamptz,
  -- kjorer: i gang (eller stoppet uten å melde fra)
  -- ok: alle prosjektene kom med
  -- delvis: minst ett prosjekt feilet, resten er tatt
  -- feil: ingen kopi ble tatt
  status text not null default 'kjorer'
    check (status in ('kjorer', 'ok', 'delvis', 'feil')),
  maskin text,
  mappe text,
  byte bigint,
  prosjekter jsonb not null default '[]'::jsonb,
  melding text
);

create index if not exists sikkerhetskopier_startet_idx
  on public.sikkerhetskopier (startet desc);

alter table public.sikkerhetskopier enable row level security;

drop policy if exists "admin ser sikkerhetskopier" on public.sikkerhetskopier;
create policy "admin ser sikkerhetskopier"
  on public.sikkerhetskopier for select using (public.er_admin());

revoke all on public.sikkerhetskopier from anon;
grant select on public.sikkerhetskopier to authenticated;

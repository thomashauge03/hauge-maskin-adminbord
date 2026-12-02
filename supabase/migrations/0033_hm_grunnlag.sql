-- ═══════════════════════════════════════════════════════════
-- HM Grunnlag inn i brukerstyringen.
--
-- HM Grunnlag (masseberegning, grøft og innmålte rør – repoet
-- thomashauge03/masseberegner) får innlogging og en felles prosjektbase.
-- Den bor i skjemaet `hm_grunnlag` i navet, ved siden av adminbordet, som
-- brøytingen gjør i `broyting` (se 0030):
--
--   * Skjemaet lages av masseberegner/supabase/migrations/0001_fellesbase.sql,
--     som kjøres i navet FØR denne. Navet har sin egen public.prosjekter
--     (prosjektlista fra SmartDok), så HM Grunnlag står ikke i public.
--   * hm_grunnlag.brukere (bruker_id → auth.users, epost, rolle) ER
--     tilgangen. auth.users deles med de andre appene, så en konto i navet
--     slipper ikke inn i HM Grunnlag uten en rad her – og de fleste har
--     konto alt.
--   * Ingen aktiv-kolonne: «Ta bort» sletter raden. Prosjektene peker ikke
--     på brukeren (endret_av er e-posten som tekst), så ingenting blir
--     hengende.
--   * Alle med tilgang ser og lagrer alle prosjektene; rollen er bare
--     «bruker» foreløpig.
--
-- Kjøres i SQL-editoren i navet. Kan kjøres flere ganger.
-- ═══════════════════════════════════════════════════════════

-- Prosjektet og kontoen hentes fra adminbordets egen rad. Uten den ville
-- resten gjort ingenting, i stillhet.
do $$ begin
  if not exists (select 1 from public.systemer where slug = 'adminbord' and supabase_prosjekt_ref is not null) then
    raise exception 'Fant ikke adminbordet med prosjektreferanse i public.systemer';
  end if;
  if not exists (select 1 from information_schema.tables where table_schema = 'hm_grunnlag' and table_name = 'brukere') then
    raise exception 'hm_grunnlag.brukere finnes ikke – kjør masseberegner/supabase/migrations/0001_fellesbase.sql først';
  end if;
end $$;

insert into public.systemer (
  slug, navn, beskrivelse,
  supabase_prosjekt_ref, supabase_url, db_skjema, konto_id,
  github_repo, sortering, notat
)
select 'hm-grunnlag', 'HM Grunnlag',
       'Masseberegning, grøft og innmålte rør. Prosjektene deles mellom alle med tilgang.',
       a.supabase_prosjekt_ref, a.supabase_url, 'hm_grunnlag', a.konto_id,
       'thomashauge03/masseberegner', 100,
       'Bor i skjemaet hm_grunnlag i navet, ved siden av adminbordet.'
         || ' Tilgang er en rad i hm_grunnlag.brukere.'
  from public.systemer a
 where a.slug = 'adminbord'
on conflict (slug) do nothing;

-- Fantes systemet fra før uten database, får det navet nå
update public.systemer s
   set supabase_prosjekt_ref = a.supabase_prosjekt_ref,
       supabase_url          = a.supabase_url,
       db_skjema             = 'hm_grunnlag',
       konto_id              = a.konto_id
  from public.systemer a
 where s.slug = 'hm-grunnlag'
   and a.slug = 'adminbord'
   and s.supabase_prosjekt_ref is null;


insert into public.tilgangsoppsett (
  system_id, skjema, tabell, bruker_kolonne, bruker_nokkel,
  rolle_kolonne, aktiv_kolonne, modell, etikett, kan_skrive, sortering,
  ekstra_kolonner, notat
)
select s.id, 'hm_grunnlag', 'brukere', 'bruker_id', 'auth_id',
       'rolle', null, 'rolletabell', 'Tilgang', true, 10,
       jsonb_build_object('epost', '{{epost}}'),
       'hm_grunnlag.brukere. Raden er tilgangen: en konto i navet alene slipper ikke inn.'
         || E'\n\nNøklet på auth-id. Kontoen er felles med adminbordet og de andre'
         || ' appene i navet, så de fleste finnes alt.'
         || E'\n\nIngen aktiv-kolonne: «Ta bort» sletter raden.'
  from public.systemer s
 where s.slug = 'hm-grunnlag'
on conflict (system_id, etikett) do nothing;


insert into public.system_roller (system_id, verdi, etikett, beskrivelse, er_standard, sortering)
select s.id, 'bruker', 'Bruker', 'Ser og lagrer alle prosjektene.', true, 10
  from public.systemer s
 where s.slug = 'hm-grunnlag'
on conflict (system_id, verdi) do nothing;

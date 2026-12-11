-- ═══════════════════════════════════════════════════════════
-- Techauge: kundene og leveransene som fantes da kundelista ble laget
--
-- Lest ut av repoene i Techauge AS-mappa 2026-12-11. Systemene som alt står
-- i systemregisteret kobles på slug, så adresse og driftsstatus kommer
-- derfra. Resten har bare repoet, fordi produksjonsadressen ikke sto noe
-- sted å lese; den fylles inn i appen.
--
-- Statusen på Jaktcompagniet og Anker Solutions er satt til «kunde» fordi
-- sidene er bygget, ikke fordi noen avtale er kjent. Sjekk dem.
--
-- `on conflict do nothing` og `where not exists` gjør at fila kan kjøres om
-- igjen uten å lage dubletter eller overskrive det som er endret i appen.
-- ═══════════════════════════════════════════════════════════

insert into public.techauge_kunder (navn, status, sted, notat) values
  ('Hauge Maskin AS', 'kunde', null,
   'Alle Hauge Maskin-systemene. Driftsstatus står i adminbordet.'),
  ('Jaktcompagniet', 'kunde', 'Evje',
   'Nettside og produktkatalog. Sjekk status og avtale.'),
  ('Anker Solutions', 'kunde', null,
   'Utleieside med katalog, leieliste og betaling med Vipps eller kort. Sjekk status og avtale.')
on conflict do nothing;

-- Systemene i registeret, koblet på slug.
insert into public.techauge_leveranser (kunde_id, navn, type, status, system_id)
select k.id, s.navn,
       case when s.slug = 'heimeside' then 'nettside' else 'system' end,
       'i_drift', s.id
from public.systemer s
cross join public.techauge_kunder k
where lower(k.navn) = lower('Hauge Maskin AS')
  and not exists (select 1 from public.techauge_leveranser l where l.system_id = s.id);

-- Hauge Maskin-repoer som ikke står i registeret.
insert into public.techauge_leveranser (kunde_id, navn, type, status, github_repo)
select k.id, v.navn, v.type, 'i_drift', v.repo
from public.techauge_kunder k
cross join (values
  ('Brøyting', 'system', 'thomashauge03/haugemaskinbroyting'),
  ('Kalender', 'system', 'thomashauge03/hauge-maskin-kalender'),
  ('Internbelastning', 'system', 'thomashauge03/hauge-maskin-internbelastning'),
  ('Innboks', 'system', 'thomashauge03/innboks'),
  ('Varslingskontroll', 'system', 'thomashauge03/varslingskontroll'),
  ('Massekalk', 'system', 'thomashauge03/masseberegner'),
  ('Mobilappen', 'app', 'thomashauge03/hauge-maskin-mobil')
) as v (navn, type, repo)
where lower(k.navn) = lower('Hauge Maskin AS')
  and not exists (
    select 1 from public.techauge_leveranser l
    left join public.systemer s on s.id = l.system_id
    where l.github_repo = v.repo or s.github_repo = v.repo
  );

insert into public.techauge_leveranser (kunde_id, navn, type, status, github_repo)
select k.id, v.navn, v.type, 'i_drift', v.repo
from public.techauge_kunder k
join (values
  ('Jaktcompagniet', 'Nettside og produktkatalog', 'nettside', 'thomashauge03/jaktcompagniet-digital'),
  ('Anker Solutions', 'Utleieside', 'nettbutikk', 'thomashauge03/Anker-solution')
) as v (kunde, navn, type, repo) on lower(k.navn) = lower(v.kunde)
where not exists (select 1 from public.techauge_leveranser l where l.github_repo = v.repo);

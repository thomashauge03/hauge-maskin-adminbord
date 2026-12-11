-- Strammere regler for Techauge (0038) og vern av navet (0039). `npm run test:sql`.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'thomas38@techauge.no'),
  ('00000000-0000-0000-0000-0000000000f2', 'eier38@hm.no')
on conflict do nothing;

insert into public.admin_brukere (id, navn, epost, rolle, aktiv, techauge) values
  ('00000000-0000-0000-0000-0000000000f1', 'Thomas', 'thomas38@techauge.no', 'eier', true, true),
  ('00000000-0000-0000-0000-0000000000f2', 'Eier HM', 'eier38@hm.no', 'eier', true, false)
on conflict do nothing;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);

insert into public.techauge_kunder (id, navn, status) values
  ('38000000-0000-0000-0000-00000000000a', 'Kunde A 38', 'lead'),
  ('38000000-0000-0000-0000-00000000000b', 'Kunde B 38', 'kunde');
insert into public.techauge_avtaler (id, kunde_id, beskrivelse, belop) values
  ('38000000-0000-0000-0000-0000000000a1', '38000000-0000-0000-0000-00000000000a', 'Drift A', 1000);
insert into public.techauge_fakturaer (kunde_id, avtale_id, nummer, beskrivelse, belop, dato) values
  ('38000000-0000-0000-0000-00000000000a', '38000000-0000-0000-0000-0000000000a1', '3801', 'Drift', 1000, '2026-12-01');

do $$
begin
  -- 2. En faktura hos B kan ikke peke på avtalen til A.
  begin
    insert into public.techauge_fakturaer (kunde_id, avtale_id, beskrivelse, belop, dato)
    values ('38000000-0000-0000-0000-00000000000b', '38000000-0000-0000-0000-0000000000a1', 'Feil', 1, '2026-12-01');
    raise exception 'Faktura fikk peke på en annen kundes avtale';
  exception when foreign_key_violation then null;
  end;

  -- 3. Samme nummer to ganger, også med mellomrom rundt.
  begin
    insert into public.techauge_fakturaer (kunde_id, nummer, beskrivelse, belop, dato)
    values ('38000000-0000-0000-0000-00000000000a', ' 3801 ', 'Dobbel', 1000, '2026-12-01');
    raise exception 'Samme fakturanummer ble lagret to ganger';
  exception when unique_violation then null;
  end;

  -- 1. En kunde med fakturaer kan ikke slettes.
  begin
    delete from public.techauge_kunder where id = '38000000-0000-0000-0000-00000000000a';
    raise exception 'Kunden ble slettet med fakturaene';
  exception when restrict_violation then null;
  end;

  -- 7. Tilbudsdato settes når kunden flyttes til tilbud.
  update public.techauge_kunder set status = 'tilbud' where id = '38000000-0000-0000-0000-00000000000a';
  if (select tilbud_sendt from public.techauge_kunder where id = '38000000-0000-0000-0000-00000000000a') is null then
    raise exception 'tilbud_sendt ble ikke satt';
  end if;

  -- 4. Statusloggen kan ikke skrives fra klienten, og avsenderen kan ikke forfalskes.
  begin
    insert into public.techauge_aktiviteter (kunde_id, type, fra_status, til_status)
    values ('38000000-0000-0000-0000-00000000000a', 'status', 'lead', 'kunde');
    raise exception 'Klienten fikk skrive en statusrad';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.techauge_aktiviteter (kunde_id, type, tekst, opprettet_av)
    values ('38000000-0000-0000-0000-00000000000a', 'samtale', 'Falsk', '00000000-0000-0000-0000-0000000000f2');
    raise exception 'Avsenderen kunne settes til en annen';
  exception when insufficient_privilege then null;
  end;
  if (select count(*) from public.techauge_aktiviteter
      where kunde_id = '38000000-0000-0000-0000-00000000000a' and type = 'status') <> 2 then
    raise exception 'Statusbyttene ble ikke logget av triggeren';
  end if;
end
$$;

-- 8. «Gjort» logger samtalen og setter neste steg i én omgang.
update public.techauge_kunder set neste_steg = 'Ringe', neste_steg_dato = '2026-12-01'
  where id = '38000000-0000-0000-0000-00000000000a';
select public.techauge_fullfor_steg('38000000-0000-0000-0000-00000000000a', 'samtale', 'Snakket om prisen', 'Sende avtale', '2026-12-20');

do $$
begin
  if (select neste_steg from public.techauge_kunder where id = '38000000-0000-0000-0000-00000000000a') <> 'Sende avtale' then
    raise exception 'Neste steg ble ikke satt';
  end if;
  if not exists (select 1 from public.techauge_aktiviteter
      where kunde_id = '38000000-0000-0000-0000-00000000000a' and type = 'samtale'
        and tekst like 'Snakket om prisen%(Gjort: Ringe)') then
    raise exception 'Samtalen ble ikke logget med det som var gjort';
  end if;
  -- 6. Sist kontakt kommer fra viewet, med radsikkerheten på.
  if not exists (select 1 from public.techauge_siste_kontakt where kunde_id = '38000000-0000-0000-0000-00000000000a') then
    raise exception 'Sist kontakt mangler i viewet';
  end if;
end
$$;

-- ── Eier uten Techauge (0039) ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', false);

do $$
begin
  if exists (select 1 from public.techauge_siste_kontakt) then
    raise exception 'Eier uten techauge ser sist kontakt';
  end if;
  begin
    update public.admin_brukere set aktiv = false where id = '00000000-0000-0000-0000-0000000000f1';
    raise exception 'Eier uten techauge fikk låse ute en Techauge-konto';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.techauge_fullfor_steg('38000000-0000-0000-0000-00000000000a', 'notat', 'Snik', null, null);
    raise exception 'Eier uten techauge fikk fullføre et steg';
  exception when no_data_found then null;
  end;
end
$$;

-- Personen kan fortsatt endre sin egen rad.
update public.admin_brukere set navn = 'Eier HM 2' where id = '00000000-0000-0000-0000-0000000000f2';

reset role;
-- Uten innlogget bruker, som SQL-konsollen.
select set_config('request.jwt.claim.sub', '', false);

do $$
begin
  if not (select aktiv from public.admin_brukere where id = '00000000-0000-0000-0000-0000000000f1') then
    raise exception 'Techauge-kontoen ble låst ute likevel';
  end if;
  if (select navn from public.admin_brukere where id = '00000000-0000-0000-0000-0000000000f2') <> 'Eier HM 2' then
    raise exception 'Egen rad kunne ikke endres';
  end if;
  -- 0039.1: URL-en må høre til prosjektreferansen.
  begin
    insert into public.systemer (slug, navn, supabase_prosjekt_ref, supabase_url)
    values ('test-38', 'Test 38', 'abcdefghijklmnopqrst', 'https://angriper.example');
    raise exception 'En fremmed URL ble godtatt';
  exception when check_violation then null;
  end;
  insert into public.systemer (slug, navn, supabase_prosjekt_ref, supabase_url)
  values ('test-38', 'Test 38', 'abcdefghijklmnopqrst', 'https://abcdefghijklmnopqrst.supabase.co');
end
$$;

-- 0039.3: Et passord en annen har satt, gir ikke tilgang før det er byttet.
update public.admin_brukere set ma_bytte_passord = true where id = '00000000-0000-0000-0000-0000000000f1';
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
do $$
begin
  if exists (select 1 from public.techauge_kunder) then
    raise exception 'Konto som må bytte passord ser Techauge-dataene';
  end if;
end
$$;
reset role;
-- Uten innlogget bruker, som SQL-konsollen.
select set_config('request.jwt.claim.sub', '', false);
update public.admin_brukere set ma_bytte_passord = false where id = '00000000-0000-0000-0000-0000000000f1';

-- Techauge-tabellene og de felles gjøremålene (0034, 0035, 0036). `npm run test:sql`.
--
-- Det som skal holde: bare admins med techauge = true ser kundelista, og en
-- som ikke ser den kan heller ikke knytte et gjøremål til en kunde.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'thomas@techauge.no'),
  ('00000000-0000-0000-0000-0000000000e2', 'drift@hm.no')
on conflict do nothing;

insert into public.admin_brukere (id, navn, epost, rolle, aktiv, techauge) values
  ('00000000-0000-0000-0000-0000000000e1', 'Thomas', 'thomas@techauge.no', 'eier', true, true),
  ('00000000-0000-0000-0000-0000000000e2', 'Drift', 'drift@hm.no', 'eier', true, false)
on conflict do nothing;

-- Startdataene fra 0035 er på plass, og kan kjøres om igjen uten dubletter.
do $$
declare
  før int;
begin
  if not exists (select 1 from public.techauge_kunder where navn = 'Hauge Maskin AS') then
    raise exception 'Hauge Maskin AS mangler i kundelista';
  end if;
  select count(*) into før from public.techauge_leveranser;
  if før < 3 then
    raise exception 'For få leveranser fra startdataene: %', før;
  end if;
end
$$;

-- ── Techauge-admin ser og skriver ───────────────────────────────
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);

insert into public.techauge_kunder (id, navn, status)
values ('30000000-0000-0000-0000-000000000001', 'Testbedrift AS', 'lead');

insert into public.gjoremal (tittel, firma, kunde_id)
values ('Send tilbud', 'techauge', '30000000-0000-0000-0000-000000000001');

do $$
begin
  if (select count(*) from public.techauge_kunder) < 4 then
    raise exception 'Techauge-admin ser ikke kundene';
  end if;
  if not exists (select 1 from public.gjoremal where kunde_id = '30000000-0000-0000-0000-000000000001') then
    raise exception 'Gjøremålet med kunde ble ikke lagret';
  end if;
end
$$;

-- ── Drift-admin uten techauge ser ingenting ─────────────────────
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e2', false);

do $$
begin
  if exists (select 1 from public.techauge_kunder) then
    raise exception 'Admin uten techauge ser kundelista';
  end if;
  if exists (select 1 from public.techauge_leveranser) then
    raise exception 'Admin uten techauge ser leveransene';
  end if;
  if exists (select 1 from public.gjoremal) then
    raise exception 'Admin ser andres gjøremål';
  end if;
end
$$;

-- Gjøremål uten kunde går fint, som før.
insert into public.gjoremal (tittel) values ('Bytt olje på hjullasteren');

do $$
begin
  begin
    insert into public.gjoremal (tittel, kunde_id)
    values ('Snik', '30000000-0000-0000-0000-000000000001');
    raise exception 'Admin uten techauge fikk knytte gjøremål til en kunde';
  exception when insufficient_privilege then
    null;
  end;

  update public.techauge_kunder set navn = 'Kapret' where id = '30000000-0000-0000-0000-000000000001';
  delete from public.techauge_kunder;
end
$$;

-- 0036: en eier uten techauge kan ikke gi seg selv tilgangen.
do $$
begin
  begin
    update public.admin_brukere set techauge = true where id = '00000000-0000-0000-0000-0000000000e2';
    raise exception 'Admin uten techauge fikk gi seg selv tilgang';
  exception when insufficient_privilege then
    null;
  end;
  -- Andre felt kan eieren fortsatt endre.
  update public.admin_brukere set navn = 'Drift HM' where id = '00000000-0000-0000-0000-0000000000e2';
end
$$;

reset role;

do $$
begin
  if (select navn from public.techauge_kunder where id = '30000000-0000-0000-0000-000000000001') <> 'Testbedrift AS' then
    raise exception 'Admin uten techauge fikk endre en kunde';
  end if;
  if (select techauge from public.admin_brukere where id = '00000000-0000-0000-0000-0000000000e2') then
    raise exception 'Drift-admin har fått techauge';
  end if;
  if (select navn from public.admin_brukere where id = '00000000-0000-0000-0000-0000000000e2') <> 'Drift HM' then
    raise exception 'Eieren fikk ikke endre navn lenger';
  end if;
  if (select firma from public.gjoremal where tittel = 'Bytt olje på hjullasteren') <> 'hauge_maskin' then
    raise exception 'Gjøremål uten firma skal bli Hauge Maskin';
  end if;
end
$$;

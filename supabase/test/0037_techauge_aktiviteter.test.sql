-- Historikken (0037). `npm run test:sql`.
--
-- Det som skal holde: statusbytter logges av seg selv, Techauge-admin kan
-- skrive samtaler, og en admin uten techauge ser og skriver ingenting.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'thomas@techauge.no'),
  ('00000000-0000-0000-0000-0000000000e2', 'drift@hm.no')
on conflict do nothing;

insert into public.admin_brukere (id, navn, epost, rolle, aktiv, techauge) values
  ('00000000-0000-0000-0000-0000000000e1', 'Thomas', 'thomas@techauge.no', 'eier', true, true),
  ('00000000-0000-0000-0000-0000000000e2', 'Drift', 'drift@hm.no', 'eier', true, false)
on conflict do nothing;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);

insert into public.techauge_kunder (id, navn, status)
values ('30000000-0000-0000-0000-000000000037', 'Historikk AS', 'lead');
update public.techauge_kunder set status = 'dialog' where id = '30000000-0000-0000-0000-000000000037';
-- Samme status igjen skal ikke gi en ny rad.
update public.techauge_kunder set navn = 'Historikk AS', status = 'dialog' where id = '30000000-0000-0000-0000-000000000037';

insert into public.techauge_aktiviteter (kunde_id, type, tekst)
values ('30000000-0000-0000-0000-000000000037', 'samtale', 'Ringte om tilbudet');

do $$
begin
  if (select count(*) from public.techauge_aktiviteter
      where kunde_id = '30000000-0000-0000-0000-000000000037' and type = 'status') <> 2 then
    raise exception 'Statusbyttene ble ikke logget riktig';
  end if;
  if not exists (select 1 from public.techauge_aktiviteter
      where kunde_id = '30000000-0000-0000-0000-000000000037'
        and fra_status = 'lead' and til_status = 'dialog') then
    raise exception 'Byttet lead → dialog mangler';
  end if;
  if (select opprettet_av from public.techauge_aktiviteter where tekst = 'Ringte om tilbudet')
     <> '00000000-0000-0000-0000-0000000000e1' then
    raise exception 'Hvem som skrev det, ble ikke lagret';
  end if;
  begin
    insert into public.techauge_aktiviteter (kunde_id, type, tekst)
    values ('30000000-0000-0000-0000-000000000037', 'samtale', '   ');
    raise exception 'En tom samtale ble lagret';
  exception when check_violation then
    null;
  end;
end
$$;

-- ── Admin uten techauge ─────────────────────────────────────────
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e2', false);

do $$
begin
  if exists (select 1 from public.techauge_aktiviteter) then
    raise exception 'Admin uten techauge ser historikken';
  end if;
  begin
    insert into public.techauge_aktiviteter (kunde_id, type, tekst)
    values ('30000000-0000-0000-0000-000000000037', 'notat', 'Snik');
    raise exception 'Admin uten techauge fikk skrive i historikken';
  exception when insufficient_privilege then
    null;
  end;
end
$$;

reset role;

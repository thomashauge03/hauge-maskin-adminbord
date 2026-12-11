-- ═══════════════════════════════════════════════════════════
-- Bare den som har Techauge-tilgang kan gi den bort
--
-- Policyen «eier endrer admin_brukere» (0001) slipper en eier til å endre
-- alle kolonner på alle admins, også sin egen. Da 0034 la til
-- `techauge`-kolonnen, kunne dermed enhver eier av adminbordet slå den på
-- for seg selv fra nettleseren og lese Techauge sin kundeliste og økonomi.
--
-- En trigger heller enn en strammere policy, fordi resten av eierens
-- rettigheter (navn, rolle, aktiv) skal stå som før. Uten innlogget bruker
-- (SQL-konsollen, migrasjoner) er auth.uid() null, og da går det gjennom.
-- ═══════════════════════════════════════════════════════════

create or replace function public.vern_techauge_flagg()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.techauge is distinct from old.techauge
     and auth.uid() is not null
     and not public.er_techauge() then
    raise exception 'Bare en med Techauge-tilgang kan endre den'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

drop trigger if exists vern_techauge_flagg on public.admin_brukere;
create trigger vern_techauge_flagg
  before update of techauge on public.admin_brukere
  for each row execute function public.vern_techauge_flagg();

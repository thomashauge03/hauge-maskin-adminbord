-- Utleie (xghaogvmohevcgvnapvu). Som felles.sql, men slår i tillegg sammen
-- appens eget flagg i admin_brukere, så et bytte ett sted aldri gir et nytt
-- tvunget bytte rett etterpå.

create or replace function public.hm_ma_bytte_passord()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select (u.raw_app_meta_data ->> 'ma_bytte_passord')::boolean
       from auth.users u
      where u.id = auth.uid()),
    false
  )
  or exists (
    select 1 from public.admin_brukere a
     where a.id = auth.uid() and a.ma_bytte_passord
  )
$$;

create or replace function public.hm_passord_byttet()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return;
  end if;
  update auth.users
     set raw_app_meta_data = raw_app_meta_data - 'ma_bytte_passord'
   where id = auth.uid()
     and raw_app_meta_data ? 'ma_bytte_passord';
  update public.admin_brukere
     set ma_bytte_passord = false
   where id = auth.uid()
     and ma_bytte_passord;
end
$$;

revoke all on function public.hm_ma_bytte_passord() from public, anon;
revoke all on function public.hm_passord_byttet() from public, anon;
grant execute on function public.hm_ma_bytte_passord() to authenticated;
grant execute on function public.hm_passord_byttet() to authenticated;

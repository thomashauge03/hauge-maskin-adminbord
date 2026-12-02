-- Felles «må bytte passord» for navet (rxlkybaarxvyrrkkzjhj): adminbordet,
-- SmartDok til PDF, Brøytesystem og Kalender deler denne innloggingen.
-- Se docs/PASSORDBYTTE.md.
--
-- Kalenderens eget flagg slås sammen: passordet er felles, så et bytte i
-- brøytesystemet skal ikke gi et nytt tvunget bytte i kalenderen.
--
-- admin_brukere.ma_bytte_passord er bevisst UTENFOR. Adminbordet krever 12
-- tegn mot 8 i appene; ble flagget nullstilt herfra, kunne et 8-tegns passord
-- satt i en app slippe forbi adminbordets krav. Adminbordet sjekker selv
-- både sitt eget flagg og app_metadata.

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
    select 1 from kalender.medlem m
     where m.id = kalender.meg() and m.ma_bytte_passord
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
  update kalender.medlem
     set ma_bytte_passord = false
   where id = kalender.meg()
     and ma_bytte_passord;
end
$$;

revoke all on function public.hm_ma_bytte_passord() from public, anon;
revoke all on function public.hm_passord_byttet() from public, anon;
grant execute on function public.hm_ma_bytte_passord() to authenticated;
grant execute on function public.hm_passord_byttet() to authenticated;

-- Rørlager (xxnumwvkrmoqwduwmdrh). Erstatter appens to funksjoner med samme
-- navn og signatur, så NyttPassord.tsx og useKravOmNyttPassord virker videre
-- uten endring – de ser nå også flagget adminbordet setter.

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
  or coalesce(
    (select s.ma_bytte_passord
       from public.system_users s
      where lower(s.email) = lower(auth.jwt() ->> 'email')
      limit 1),
    false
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
  update public.system_users
     set ma_bytte_passord = false
   where lower(email) = lower(auth.jwt() ->> 'email')
     and ma_bytte_passord;
end
$$;

revoke all on function public.hm_ma_bytte_passord() from public, anon;
revoke all on function public.hm_passord_byttet() from public, anon;
grant execute on function public.hm_ma_bytte_passord() to authenticated;
grant execute on function public.hm_passord_byttet() to authenticated;

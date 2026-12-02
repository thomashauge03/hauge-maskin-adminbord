-- Felles passordbytte-flagg. Kjøres i prosjekter der ingen app har eget
-- «må bytte passord»-flagg: Tilbudssystem (rmlczuhipndlvfvkpznm),
-- Lager + heimeside (uimvobhdoawqyokgdfcb), Leveringsseddel (mrdcsqlmxftwgdjdogxv).
-- Se docs/PASSORDBYTTE.md for hvorfor flagget ligger i app_metadata.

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
end
$$;

revoke all on function public.hm_ma_bytte_passord() from public, anon;
revoke all on function public.hm_passord_byttet() from public, anon;
grant execute on function public.hm_ma_bytte_passord() to authenticated;
grant execute on function public.hm_passord_byttet() to authenticated;

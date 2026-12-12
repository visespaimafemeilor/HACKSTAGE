-- Permite utilizatorului să-și părăsească echipa (șterge doar rândul lui din team_members).
-- Scrierea directă din client e blocată de RLS; o facem prin RPC.
create or replace function public.leave_team()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_team uuid;
begin
  if auth.uid() is null then
    raise exception using message = 'UNAUTHENTICATED', detail = 'Nu ești autentificat.';
  end if;

  select team_id into v_team from public.team_members where user_id = auth.uid();
  if v_team is null then
    return; -- nu e în echipă, nimic de făcut
  end if;

  delete from public.team_members where user_id = auth.uid();

  -- dacă echipa a rămas goală, o ștergem
  if not exists (select 1 from public.team_members where team_id = v_team) then
    delete from public.teams where id = v_team;
  end if;
end
$$;

revoke execute on function public.leave_team() from public, anon, authenticated;
grant execute on function public.leave_team() to authenticated;

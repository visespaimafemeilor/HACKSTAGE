-- Pozițiile colegilor de echipă pe hartă (punctul fiecăruia, nu doar centrul echipei).
--
-- Regulile, impuse aici și nu doar în UI:
--   * vezi poziția ta și pe a colegilor din echipa ta (aceeași regulă ca "pos self or teammate");
--   * un coleg în ghost mode nu apare ("Nu apari pe hartă");
--   * 14–15 ani: fără hartă cu persoane, deci nici colegii (planul tehnic). Poziția proprie tot nu
--     o întoarcem: UI-ul de 14–15 nu arată oameni pe hartă.
-- security definer: citește positions + profiles fără RLS, dar filtrează singur pe auth.uid().
-- Fără sesiune sau fără profil, my_age_group() e null, deci nu iese niciun rând.

create or replace function public.teammate_positions()
returns table (
  user_id      uuid,
  display_name text,
  queue_id     text,
  x            double precision,
  y            double precision,
  is_me        boolean
)
language sql stable security definer set search_path = ''
as $$
  select p.user_id, pr.display_name, p.queue_id, p.x, p.y, p.user_id = auth.uid()
  from public.positions p
  join public.profiles pr on pr.id = p.user_id
  where public.my_age_group() is distinct from '14_15'::public.age_group
    and public.my_age_group() is not null
    and (
      p.user_id = auth.uid()
      or (
        not pr.is_ghost
        and p.user_id in (select tm.user_id from public.team_members tm where tm.team_id = public.my_team())
      )
    )
$$;

revoke execute on function public.teammate_positions() from public, anon;
grant execute on function public.teammate_positions() to authenticated;

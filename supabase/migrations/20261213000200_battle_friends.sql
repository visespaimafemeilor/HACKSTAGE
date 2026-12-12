-- 1 vs 1 cu prietenii: un prieten poate fi provocat și când e în ghost mode. Ghost înseamnă „nu mă văd și
-- nu mă găsesc necunoscuții” (hartă, echipe noi, lista de jucători solo); prietenii tăi nu sunt necunoscuți.
-- Restul regulilor rămân: același festival și aceeași grupă de vârstă, fără 14–15, nimeni deja în battle.
-- Clientul arată prietenii într-o listă separată în Battle → 1 vs 1 (lista de pe hartă are doar jucătorii solo).
--
-- Depinde de 20261212230100_battle_settings.sql (battle_challenge_player) și 20261212235200_direct_messages.sql
-- (is_my_friend).

create or replace function public.battle_challenge_player(p_user uuid, p_total integer default null, p_seconds integer default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me    public.profiles;
  other public.profiles;
  b     public.battles;
begin
  if auth.uid() is null then
    raise exception using message = 'UNAUTHENTICATED', detail = 'Nu ești autentificat.';
  end if;
  if p_user is null or p_user = auth.uid() then
    raise exception using message = 'BAD_INPUT', detail = 'Nu te poți provoca pe tine.';
  end if;
  perform public.battle_check_settings(p_total, p_seconds);

  select * into me from public.profiles where id = auth.uid();
  select * into other from public.profiles where id = p_user;

  if me.age_group = '14_15' then
    raise exception using message = 'FORBIDDEN', detail = '1 vs 1 cu jucători din coadă e disponibil de la 16 ani.';
  end if;
  if other.id is null or other.festival_id <> me.festival_id or other.age_group <> me.age_group
     or other.age_group = '14_15' or (other.is_ghost and not public.is_my_friend(other.id)) then
    raise exception using message = 'FORBIDDEN', detail = 'Poți provoca doar jucători din festivalul și grupa ta de vârstă.';
  end if;

  perform pg_advisory_xact_lock(hashtext('battle-user:' || least(me.id, other.id)::text));
  perform pg_advisory_xact_lock(hashtext('battle-user:' || greatest(me.id, other.id)::text));

  if public.battle_busy(
       array(select team_id from public.team_members where user_id in (me.id, other.id)),
       array[me.id, other.id]) then
    raise exception using message = 'BAD_INPUT', detail = 'Unul dintre voi e deja într-un battle.';
  end if;

  insert into public.battles (mode, festival_id, age_group, player_a, player_b, total_q, q_seconds)
  values ('solo', me.festival_id, me.age_group, me.id, other.id,
          coalesce(p_total, 5), coalesce(p_seconds, public.battle_question_seconds()))
  returning * into b;

  perform public.battle_pick_rounds(b.id, me.festival_id, b.total_q);
  return public.battle_json(b);
end $$;

revoke execute on function public.battle_challenge_player(uuid, integer, integer) from public, anon;
grant execute on function public.battle_challenge_player(uuid, integer, integer) to authenticated;

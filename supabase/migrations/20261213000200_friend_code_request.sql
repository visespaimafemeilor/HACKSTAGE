-- Adăugarea după cod (QU-XXXX) nu mai face prieteni pe loc: trimite o cerere de prietenie, pe care
-- celălalt o acceptă sau o refuză (aceleași cereri ca de la colegii de echipă, 20261212235100_teammate_profiles.sql).
--
-- Reguli (ca la send_friend_request):
--   - codul se verifică la fel ca înainte (formă, propriul cod, același festival și aceeași grupă -> altfel FORBIDDEN);
--   - deja prieteni -> 'friends';
--   - ți-a trimis el o cerere (chiar refuzată de tine mai demult) -> vreți amândoi, deci deveniți prieteni -> 'friends';
--   - altfel cererea rămâne în așteptare -> 'sent'. Un refuz nu se anunță și nu poți insista
--     (cererea refuzată rămâne, deci nu reapare la celălalt).
--
-- request: {"p_code": "QU-7K3F"}  response: {"status": "sent" | "friends", "display_name": "Radu"}
-- erori: BAD_INPUT | FORBIDDEN

create or replace function public.add_friend(p_code text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me     public.profiles := public.require_me();
  clean  text := regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
  code   text;
  other  public.profiles;
  status text;
begin
  code := case when clean like 'QU%' then 'QU-' || substr(clean, 3) else 'QU-' || clean end;
  if code !~ '^QU-[A-Z0-9]{4}$' then
    raise exception using message = 'BAD_INPUT', detail = 'Codul are forma QU-XXXX.';
  end if;
  if code = public.friend_code(me.id) then
    raise exception using message = 'BAD_INPUT', detail = 'Ăsta e codul tău. Cere-l pe al prietenului.';
  end if;

  select * into other from public.profiles p where public.friend_code(p.id) = code and p.id <> me.id limit 1;
  if other.id is null then
    raise exception using message = 'BAD_INPUT', detail = 'Nu am găsit pe nimeni cu codul ăsta.';
  end if;
  if other.festival_id <> me.festival_id or other.age_group <> me.age_group then
    raise exception using message = 'FORBIDDEN',
      detail = 'Codul e al cuiva de la alt festival sau din altă grupă de vârstă. Din motive de siguranță, prietenii trebuie să fie din aceeași grupă.';
  end if;

  -- două cereri simultane între aceiași doi oameni: una după alta
  perform pg_advisory_xact_lock(hashtext('friend:' || least(me.id, other.id)::text || greatest(me.id, other.id)::text));

  if exists (select 1 from public.friends where user_id = me.id and friend_id = other.id) then
    status := 'friends';
  elsif exists (select 1 from public.friend_requests where from_user = other.id and to_user = me.id) then
    insert into public.friends (user_id, friend_id) values (me.id, other.id), (other.id, me.id)
    on conflict do nothing;
    delete from public.friend_requests
    where (from_user = me.id and to_user = other.id) or (from_user = other.id and to_user = me.id);
    status := 'friends';
  else
    insert into public.friend_requests (from_user, to_user) values (me.id, other.id) on conflict do nothing;
    status := 'sent';
  end if;

  return jsonb_build_object('status', status, 'display_name', other.display_name);
end $$;

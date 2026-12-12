-- Chat de echipă: mesajele se văd doar în echipa ta, live (Realtime), și dispar după 24 de ore.
--
-- Siguranță:
--   * citesc doar membrii echipei (RLS pe my_team()); cine iese nu mai vede nimic;
--   * clientul nu scrie direct în tabel: doar prin send_team_message (security definer), care verifică
--     echipa, lungimea și ritmul (cel mult 8 mesaje în 30 de secunde);
--   * 14–15 ani: doar mesaje rapide predefinite (fără text liber, deci fără telefoane sau linkuri);
--   * 16–17 ani: text liber, dar fără linkuri și numere de telefon;
--   * toți: cuvintele urâte dintr-o listă scurtă sunt înlocuite cu ***;
--   * raportarea autorului merge prin reports (politica „report as me”), ca la colegii de echipă.
--
-- Mesajele predefinite sunt și în src/features/team/chat.ts; src/features/team/chat.test.ts verifică
-- că listele sunt aceleași.

create table if not exists public.team_messages (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on update cascade on delete cascade,
  body        text not null check (char_length(body) between 1 and 300),
  preset      text,
  -- clock_timestamp: ordinea reală și pentru mesajele trimise în aceeași tranzacție
  created_at  timestamptz not null default clock_timestamp()
);

create index if not exists team_messages_team_created_idx on public.team_messages (team_id, created_at desc);
create index if not exists team_messages_user_created_idx on public.team_messages (user_id, created_at desc);

alter table public.team_messages enable row level security;

drop policy if exists "team messages of my team" on public.team_messages;
create policy "team messages of my team" on public.team_messages for select
  to authenticated
  using (team_id = public.my_team() and created_at > now() - interval '24 hours');

revoke all on public.team_messages from anon, authenticated;
grant select on public.team_messages to authenticated;

-- ─── mesajele rapide ─────────────────────────────────────────────────────
create or replace function public.team_chat_preset(p_key text)
returns text
language sql immutable parallel safe set search_path = ''
as $$
  select case p_key
    when 'where'       then 'Unde sunteți?'
    when 'at_queue'    then 'Sunt la coadă, vin imediat'
    when 'five_min'    then 'Ajung în 5 minute'
    when 'wait'        then 'Așteptați-mă!'
    when 'meet_stage'  then 'Ne vedem la scenă'
    when 'meet_gate'   then 'Ne vedem la intrare'
    when 'meet_food'   then 'Ne vedem la mâncare'
    when 'battle'      then 'Facem un battle?'
    when 'yes'         then 'Da!'
    when 'no'          then 'Nu acum'
    when 'fire'        then '🔥🔥🔥'
    when 'lol'         then '😂'
    when 'heart'       then '❤️'
    when 'bye'         then 'Plec, ne vedem!'
  end
$$;

-- ─── filtrul de cuvinte ──────────────────────────────────────────────────
create or replace function public.team_chat_clean(p_text text)
returns text
language sql immutable parallel safe set search_path = ''
as $$
  select regexp_replace(
    p_text,
    '\m(pul[aăe]\w*|pizd\w*|futu\w*|fut|muie|muist\w*|cur(ul)?|căcat\w*|cacat\w*|dracu\w*|idiot\w*|prost(ule|ul|o)?|bou(le)?|fuck\w*|shit\w*|bitch\w*|cunt\w*|dick\w*|asshole\w*)\M',
    '***', 'gi')
$$;

-- ─── trimiterea ──────────────────────────────────────────────────────────
create or replace function public.send_team_message(p_body text default null, p_preset text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me      public.profiles := public.require_me();
  t_id    uuid;
  clean   text;
  recent  integer;
  msg     public.team_messages;
begin
  select team_id into t_id from public.team_members where user_id = me.id;
  if t_id is null then
    raise exception using message = 'FORBIDDEN', detail = 'Intră într-o echipă ca să scrii în chat.';
  end if;

  if p_preset is not null then
    clean := public.team_chat_preset(p_preset);
    if clean is null then
      raise exception using message = 'BAD_INPUT', detail = 'Mesaj rapid necunoscut.';
    end if;
  else
    if me.age_group = '14_15' then
      raise exception using message = 'FORBIDDEN', detail = 'La 14–15 ani poți trimite doar mesaje rapide.';
    end if;
    clean := btrim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g'));
    if char_length(clean) not between 1 and 300 then
      raise exception using message = 'BAD_INPUT', detail = 'Mesajul trebuie să aibă între 1 și 300 de caractere.';
    end if;
    if me.age_group = '16_17' and (
         clean ~* '(https?://|www\.|\m[a-z0-9-]+\.(ro|com|net|org|me|io|gg|ly|app)\M)'
      or regexp_replace(clean, '[\s.\-()]', '', 'g') ~ '(\+?40|0)7[0-9]{8}'
    ) then
      raise exception using message = 'BAD_INPUT', detail = 'Fără linkuri sau numere de telefon în chat.';
    end if;
    clean := public.team_chat_clean(clean);
  end if;

  select count(*) into recent from public.team_messages
   where user_id = me.id and created_at > now() - interval '30 seconds';
  if recent >= 8 then
    raise exception using message = 'BAD_INPUT', detail = 'Prea multe mesaje. Mai așteaptă puțin.';
  end if;

  -- mesajele mai vechi de 24 de ore ale echipei nu mai sunt păstrate
  delete from public.team_messages where team_id = t_id and created_at < now() - interval '24 hours';

  insert into public.team_messages (team_id, user_id, body, preset)
  values (t_id, me.id, clean, p_preset)
  returning * into msg;

  return jsonb_build_object(
    'id', msg.id, 'user_id', msg.user_id, 'display_name', me.display_name,
    'body', msg.body, 'preset', msg.preset, 'created_at', msg.created_at, 'is_me', true);
end $$;

-- ─── citirea ─────────────────────────────────────────────────────────────
create or replace function public.get_team_messages()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  me    public.profiles := public.require_me();
  t_id  uuid;
begin
  select team_id into t_id from public.team_members where user_id = me.id;
  if t_id is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(m order by m.created_at, m.id)
      from (
        select msg.id, msg.user_id, p.display_name, msg.body, msg.preset, msg.created_at,
               msg.user_id = me.id as is_me
          from public.team_messages msg
          join public.profiles p on p.id = msg.user_id
         where msg.team_id = t_id and msg.created_at > now() - interval '24 hours'
         order by msg.created_at desc, msg.id desc
         limit 100
      ) m
  ), '[]'::jsonb);
end $$;

revoke execute on function public.team_chat_preset(text) from public, anon;
grant execute on function public.team_chat_preset(text) to authenticated;
revoke execute on function public.team_chat_clean(text) from public, anon, authenticated;
revoke execute on function public.send_team_message(text, text) from public, anon;
grant execute on function public.send_team_message(text, text) to authenticated;
revoke execute on function public.get_team_messages() from public, anon;
grant execute on function public.get_team_messages() to authenticated;

-- ─── realtime ────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'team_messages')
  then
    alter publication supabase_realtime add table public.team_messages;
  end if;
end
$$;

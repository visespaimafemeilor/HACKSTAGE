-- Reintrare cu un bilet care are deja cont (alt telefon, browser șters, PWA reinstalată),
-- fără să mai răspunzi la întrebările de la onboarding. O cheamă doar Edge Function claim-ticket
-- (cu { resume: true }), după ce a verificat semnătura biletului.
--
-- Întoarce id-ul profilului (acum al lui p_user) sau null dacă biletul n-are încă cont.
-- Regulile sunt cele de la reintrarea din claim_ticket (20261212234100): profilul trece pe
-- contul nou, poza se scoate (e în folderul contului vechi), iar un cont care are deja alt bilet
-- primește TICKET_USED.

create or replace function public.resume_ticket(
  p_user uuid,
  p_tid text,
  p_festival text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket public.tickets;
  v_mine   public.profiles;
begin
  if p_user is null then
    raise exception using message = 'UNAUTHENTICATED', detail = 'Lipsește utilizatorul.';
  end if;

  perform pg_advisory_xact_lock(hashtext('ticket:' || p_tid));

  select * into v_ticket from public.tickets where tid = p_tid;
  if v_ticket.tid is null then
    return null;
  end if;
  if v_ticket.festival_id <> p_festival then
    raise exception using message = 'INVALID_TICKET', detail = 'Biletul nu e pentru acest festival.';
  end if;

  if v_ticket.profile_id = p_user then
    return p_user;
  end if;

  select * into v_mine from public.profiles where id = p_user;
  if v_mine.id is not null then
    raise exception using message = 'TICKET_USED', detail = 'Contul tău e deja legat de alt bilet.';
  end if;

  update public.profiles set id = p_user, avatar_path = null where id = v_ticket.profile_id;
  return p_user;
end
$$;

revoke execute on function public.resume_ticket(uuid, text, text) from public, anon, authenticated;
grant execute on function public.resume_ticket(uuid, text, text) to service_role;

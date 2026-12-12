-- Drepturile explicite pentru service_role, folosit de Edge Functions (icebreaker).
-- Local, service_role primește automat drepturi pe orice tabel nou; pe proiectele Supabase cloud noi, nu.
-- Fără ele, icebreaker primea 403 (permission denied) la citirea echipei și nu genera întrebarea.
-- Dăm doar ce citește / scrie funcția: membrii și echipa (citire), coloana icebreaker (scriere) și, pentru
-- team_common_artists (security invoker, rulează ca service_role), id-ul și artiștii din profiluri.

grant select on public.team_members to service_role;
grant select on public.teams to service_role;
grant update (icebreaker) on public.teams to service_role;
grant select (id, artists) on public.profiles to service_role;

-- GENERAT de scripts/gen-lineup-seed.ts (npm run seed:lineup). Nu edita de mână.
-- Festival: nibiru. 3 scene, 36 concerte, 4 zile.

-- ─── scene ───
insert into public.stages (id, festival_id, name, capacity, x, y) values
  ('nibiru-arena', 'nibiru', 'Scena mare', 15000, 664, 959),
  ('central-stage', 'nibiru', 'Central Stage', 8000, 1033, 404),
  ('beraria-ursus', 'nibiru', 'Berăria Ursus', 2500, 182, 431)
on conflict (id) do update set festival_id = excluded.festival_id, name = excluded.name,
  capacity = excluded.capacity, x = excluded.x, y = excluded.y;

-- ─── publicul așteptat pe zi ───
insert into public.expected_attendance (festival_id, day, people) values
  ('nibiru', 1, 26000),
  ('nibiru', 2, 30000),
  ('nibiru', 3, 32000),
  ('nibiru', 4, 28000)
on conflict (festival_id, day) do update set people = excluded.people;

-- ─── program ───
delete from public.lineup where festival_id = 'nibiru';
insert into public.lineup (festival_id, day, artist_id, artist_name, stage_id, starts_at) values
  ('nibiru', 1, 'inna', 'Inna', 'nibiru-arena', '20:00'),
  ('nibiru', 1, 'smiley', 'Smiley', 'nibiru-arena', '21:15'),
  ('nibiru', 1, 'travis-scott', 'Travis Scott', 'nibiru-arena', '22:30'),
  ('nibiru', 1, 'the-motans', 'The Motans', 'central-stage', '19:30'),
  ('nibiru', 1, 'azteca', 'Azteca', 'central-stage', '21:00'),
  ('nibiru', 1, 'dj-snake', 'DJ Snake', 'central-stage', '23:00'),
  ('nibiru', 1, 'subcarpati', 'Subcarpați', 'beraria-ursus', '19:00'),
  ('nibiru', 1, 'puya', 'Puya', 'beraria-ursus', '20:30'),
  ('nibiru', 1, 'holograf', 'Holograf', 'beraria-ursus', '22:00'),
  ('nibiru', 2, 'delia', 'Delia', 'nibiru-arena', '20:00'),
  ('nibiru', 2, 'bogdan-dlp', 'Bogdan DLP', 'nibiru-arena', '21:15'),
  ('nibiru', 2, 'ian', 'Ian', 'nibiru-arena', '22:30'),
  ('nibiru', 2, 'irina-rimes', 'Irina Rimes', 'central-stage', '19:30'),
  ('nibiru', 2, 'oscar', 'Oscar', 'central-stage', '21:00'),
  ('nibiru', 2, 'timmy-trumpet', 'Timmy Trumpet', 'central-stage', '23:00'),
  ('nibiru', 2, 'raluka', 'Raluka', 'beraria-ursus', '19:00'),
  ('nibiru', 2, 'connect-r', 'Connect-R', 'beraria-ursus', '20:30'),
  ('nibiru', 2, 'vescan', 'Vescan', 'beraria-ursus', '22:00'),
  ('nibiru', 3, 'carla-s-dreams', 'Carla''s Dreams', 'nibiru-arena', '20:00'),
  ('nibiru', 3, 'nane', 'Nane', 'nibiru-arena', '21:15'),
  ('nibiru', 3, 'playboi-carti', 'Playboi Carti', 'nibiru-arena', '22:30'),
  ('nibiru', 3, 'andra', 'Andra', 'central-stage', '19:30'),
  ('nibiru', 3, 'killa-fonic', 'Killa Fonic', 'central-stage', '21:00'),
  ('nibiru', 3, 'black-coffee', 'Black Coffee', 'central-stage', '23:00'),
  ('nibiru', 3, 'mira', 'Mira', 'beraria-ursus', '19:00'),
  ('nibiru', 3, 'feli', 'Feli', 'beraria-ursus', '20:30'),
  ('nibiru', 3, 'robert-toma', 'Robert Toma', 'beraria-ursus', '22:00'),
  ('nibiru', 4, 'spike', 'Spike', 'nibiru-arena', '20:00'),
  ('nibiru', 4, 'satra-b-e-n-z', 'Satra B.E.N.Z.', 'nibiru-arena', '21:15'),
  ('nibiru', 4, 'future', 'Future', 'nibiru-arena', '22:30'),
  ('nibiru', 4, 'theo-rose', 'Theo Rose', 'central-stage', '19:30'),
  ('nibiru', 4, 'grasu-xxl', 'Grasu XXL', 'central-stage', '21:00'),
  ('nibiru', 4, 'don-toliver', 'Don Toliver', 'central-stage', '23:00'),
  ('nibiru', 4, 'alexandra-stan', 'Alexandra Stan', 'beraria-ursus', '19:00'),
  ('nibiru', 4, 'antonia', 'Antonia', 'beraria-ursus', '20:30'),
  ('nibiru', 4, 'lele', 'Lele', 'beraria-ursus', '22:00')
;

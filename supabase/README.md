# Supabase

This directory holds the local configuration for your Supabase project, along with the migrations, functions, and seed data you add over time. Commit it to version control, but leave out local CLI state such as `.temp/` and any file with secrets, like `functions/.env`.

Run `supabase --help` to see what the CLI can do, or read the [local development guide](https://supabase.com/docs/guides/local-development).

[Supabase](https://supabase.com) is an open source Postgres development platform.

## Poze pentru „Ghicește artistul” (Battle → Poze)

Pozele NU sunt în repo și nu se descarcă de pe internet (au drepturi de autor): vin din press kit-urile
artiștilor. În repo sunt doar placeholdere (pătrat colorat cu „?”) în `public/artist-faces/`, folosite de mock.

**Unde:** bucket-ul Supabase Storage `artist-faces` (îl creează migrația `20261213010000_battle_faces.sql`):
public la citire, scriere doar cu service role, doar `image/webp`, max 40 KB pe fișier.

**Ce fișiere:** câte unul pentru fiecare întrebare din `src/data/festivals/<festival>/face-questions.json`,
la calea din câmpul `image`. Pentru Nibiru:

| fișier în bucket   | artistul (`artist_id`) |
| ------------------ | ---------------------- |
| `nibiru/f001.webp` | inna                   |
| `nibiru/f002.webp` | travis-scott           |
| `nibiru/f003.webp` | delia                  |
| `nibiru/f004.webp` | dj-snake               |
| `nibiru/f005.webp` | smiley                 |
| `nibiru/f006.webp` | irina-rimes            |
| `nibiru/f007.webp` | future                 |
| `nibiru/f008.webp` | alexandra-stan         |
| `nibiru/f009.webp` | puya                   |
| `nibiru/f010.webp` | ian                    |

**Cum arată fiecare poză:**

- deja decupată ca fișier separat: doar o porțiune din față (ochi, zâmbet, profil), nu poza întreagă;
  aplicația nu face crop din CSS, deci ce urci e exact ce se vede (și ce s-ar vedea în DevTools);
- WebP, pătrată, cam 400×400 px, sub 40 KB (ex. `cwebp -q 75 -resize 400 400 in.jpg -o f001.webp`);
- numele fișierului e id-ul întrebării (`f001.webp`), niciodată numele artistului (o verifică și baza de date).

**Cum le urci:** din dashboard (Storage → artist-faces → Upload, în folderul `nibiru/`) sau cu CLI-ul, logat
ca service role. Local, cu `npx supabase start` pornit:

```sh
npx supabase storage cp ./faces/f001.webp ss:///artist-faces/nibiru/f001.webp --experimental
```

**O întrebare nouă:** adaug-o în `face-questions.json` (variantele sunt nume din `artists.json`, toate din
`lineup.json`; `artist_id` e răspunsul corect), apoi `npm run validate:data`, `npm run seed:questions` și urcă
poza la calea din `image`. Un battle cu poze are nevoie de cel puțin atâtea întrebări cu poze câte alege
cine provoacă (maxim 10).

# QueueUp

**Coada devine locul unde îți găsești gașca de festival.**

QueueUp transformă timpul pierdut la cozile de la festival (Beach, Please! și Nibiru) într-o experiență
socială: te potrivește cu oameni din aceeași coadă care ascultă aceeași muzică, vorbiți în chatul echipei,
vă faceți prieteni, iar apoi jucați quiz-uri muzicale în echipă sau 1 vs 1, în timp real.

🔗 **Încearcă aplicația:** https://queueup-alpha.vercel.app (de pe telefon; se poate instala pe ecranul principal)

| | |
|---|---|
| **Categoria** | Evenimente live mai reușite · mai multă implicare a fanilor |
| **Echipa** | Laura Visenica· Nicolae Bianca · Maria Niculae |
| **Stare** | Prototip funcțional, online, pe server real (nu machetă) |

---

## 🎯 Impact: ce problemă rezolvăm

La festival stai mult la coadă: la intrare, la mâncare, la toalete, la roata panoramică. E timp pierdut,
iar mulți vin singuri sau în grupuri mici și nu cunosc pe nimeni.

| Pentru cine | Ce câștigă |
|---|---|
| **Fani** | Coada devine locul unde îți faci prieteni cu aceleași gusturi muzicale, în loc să stai pe telefon. |
| **Festival** | Fani mai implicați, cozi mai suportabile, oameni care vor să revină. Știe dinainte ce concerte vor fi aglomerate. |
| **Branduri și sponsori** | Battle-uri și premii sponsorizate; ecranul cu clasamentul live e spațiu natural de vizibilitate. |
| **Artiști și organizatori** | Afli ce artiști ascultă publicul, la fiecare coadă, și pe cine vrea lumea să vadă în seara aceea. |

## ✅ Funcționalitate: ce merge deja

1. **Biletul.** Scanezi codul QR de pe bilet cu camera (sau dintr-o poză). Biletul e semnat digital, deci
   nu poate fi falsificat, și ne spune festivalul și grupa de vârstă (14–15, 16–17, 18+). Contul rămâne
   salvat; dacă îl pierzi, scanezi din nou același bilet și intri direct, fără întrebări.
2. **Profilul.** Alegi un nume, artiștii pe care îi asculți și răspunzi la câteva întrebări despre tine
   (folosite la potrivire). Poți pune o poză de profil, pe care o încadrezi înainte s-o salvezi. Fără cont,
   fără parolă.
3. **Harta.** Vezi harta festivalului, cozile, cât de aglomerate sunt și unde stau echipele. Te pui la coadă
   trăgând punctul tău pe hartă. Butonul **Scene** arată cât de aglomerată va fi fiecare scenă în seara asta.
4. **„Pe cine vrei să vezi diseară?”** Votezi artistul pe care vrei să-l vezi; aplicația estimează
   aglomerarea la fiecare scenă din voturi și din publicul așteptat.
5. **Echipa (2–6 oameni).**
   - **Găsește echipă** îți arată echipele din jur, din aceeași coadă și de aceeași vârstă, cu gusturi
     muzicale apropiate, sau îți propune o echipă nouă, al cărei nume îl alegeți voi.
   - **Nimeni nu intră fără să accepte.** Dacă refuzi, nu ți se mai propune aceeași echipă.
   - Primiți o **întrebare de spart gheața generată cu AI** și vedeți artiștii pe care îi aveți în comun.
   - Deschizi **profilul unui coleg** (poză, artiști comuni, ce a spus despre el) și îi poți trimite o
     cerere de prietenie.
6. **Mesaje** (tab separat în bara de jos).
   - **Chatul echipei**, ca o conversație de grup, live. Dispare după 24 de ore.
   - **Mesaje private** cu prietenii, live. Dispar după 7 zile.
   - Numărul de mesaje necitite apare pe tab și lângă fiecare conversație.
   - La 14–15 ani se trimit doar mesaje rapide („Unde sunteți?”, „Ajung în 5 minute”…), fără text liber.
7. **Prieteni.** Fiecare are un cod (ex. `QU-ZV9S`). Adăugarea după cod sau din profilul unui coleg trimite
   o **cerere**, pe care celălalt o acceptă sau o refuză. Cu prietenii poți face echipă, le poți scrie și îi
   poți provoca la 1 vs 1, oriunde ar fi pe hartă.
8. **Battle.** Joc în timp real, **pe echipe sau 1 vs 1**. Cine provoacă alege jocul, câte întrebări
   (3–10) și cât timp pe întrebare (5–30 s); runda se încheie când au răspuns toți. Trei jocuri:
   - 🧠 **Trivia**: întrebări despre artiștii din line-up și despre festival;
   - 🎵 **Ghicește piesa după emoji**;
   - 📸 **Ghicește artistul** dintr-o porțiune din poza lui.

   **Clasamentul zilei** (`/battle/azi`) arată câștigătorii.
9. **Proiectorul** (`/projector`). Pe ecranul mare din festival rulează live clasamentul echipelor și
   battle-urile în desfășurare, cu un QR spre aplicație.

## 💡 Originalitate: ce e nou

- Nu e încă o aplicație de festival cu program și hartă: e **socializare pe baza locului unde stai
  (aceeași coadă) și a muzicii comune**, care continuă după coadă (chat, prieteni, mesaje private).
- Echipa se formează **doar cu acordul tuturor**, cu numele ales de membri.
- **AI** care scrie întrebări de început personalizate după artiștii echipei.
- **Aglomerarea scenelor estimată din voturile fanilor**, înainte să înceapă concertele.
- Jocul leagă **telefonul din buzunar de ecranul mare** din festival, în timp real.

## 🏭 Aplicabilitate: de ce poate fi folosit la un festival real

- **Merge pe orice telefon**, fără instalare din App Store / Google Play (aplicație web instalabilă, PWA),
  se descurcă și cu semnal slab și **se actualizează singură** când publicăm o versiune nouă.
- **Se leagă de bilete**: biletul e semnat criptografic și verificat pe server, deci se poate integra cu
  sistemul de ticketing al festivalului. Un bilet înseamnă un singur cont.
- **Siguranță, ce cere orice organizator:**
  - grupele de vârstă sunt separate pe server: un minor nu ajunge în echipă, în chat sau la battle cu un adult;
  - copiii de 14–15 ani nu văd pozițiile nimănui pe hartă, nu joacă 1 vs 1 și trimit doar mesaje rapide;
  - la 16–17 ani mesajele nu pot conține linkuri sau numere de telefon; pentru toți există filtru de
    cuvinte și limită de mesaje;
  - mesajele private merg **doar între prieteni**, iar chatul și mesajele dispar singure (24 de ore / 7 zile);
  - pe hartă îți vezi doar colegii de echipă; **ghost mode** te ascunde de necunoscuți oricând;
  - buton de **raportare** în echipă, chat și mesaje private; cel raportat e scos din prieteni;
  - telefonul nu poate scrie direct în baza de date: toate regulile sunt verificate pe server.
- **Se adaptează ușor:** harta, cozile, scenele, programul, artiștii și întrebările sunt date, nu cod.
  Biletele merg pentru Beach, Please! și Nibiru; harta, programul și jocurile sunt gata pentru Nibiru, iar un
  festival nou înseamnă un folder nou de date.
- **Tehnologii folosite în industrie**, cu teste automate (vezi mai jos).

## 🛠️ Cu ce e construit

| Parte | Tehnologie |
|---|---|
| Aplicația | React 19 + TypeScript, Vite, Tailwind CSS, PWA (se actualizează singură) |
| Harta | Leaflet, cu harta festivalului și coordonate proprii |
| Coduri QR | `html5-qrcode` (scanare), `qrcode` (generarea biletelor) |
| Server și bază de date | Supabase: PostgreSQL, autentificare anonimă, Realtime, Storage, reguli de acces pe rânduri (RLS) |
| Logica | Funcții SQL pe server: potrivirea echipelor, chat și mesaje private, prieteni, battle-uri și punctaj, sondajul de la scene, fiecare într-o singură tranzacție |
| Funcții pe server | Edge Functions: `claim-ticket` (verifică biletul), `icebreaker` (întrebarea AI) |
| AI | Google Gemini (`gemini-3.5-flash-lite`, răspunde în ~1 s); Claude ca alternativă; 20 de șabloane dacă AI-ul nu răspunde în 6 s |
| Găzduire | Vercel (site) + Supabase Cloud (bază de date, poze) |
| Calitate | Teste automate pentru aplicație (Vitest) și pentru server (22 de fișiere de teste SQL: securitate, vârste, echipe, chat, mesaje private, battle, confidențialitate), teste cap-coadă, lint |

## 🎬 Demo în 3 minute

1. Scanezi un bilet de test de pe telefon (îl primiți de la noi la masă), alegi numele și artiștii.
2. Pe hartă, tragi punctul tău la o coadă.
3. **Găsește echipă** → intri într-o echipă din jur sau faci una nouă → apare întrebarea AI și artiștii comuni.
4. În **Mesaje**, scrii în chatul echipei; deschizi profilul unui coleg și îi trimiți o cerere de prietenie.
5. Pornești un **battle**, alegi jocul (Trivia, Emoji sau Poze) și răspunzi la o întrebare.
6. Pe laptop, `/projector` arată clasamentul live.

## 🚀 Ce urmează

- integrare cu sistemul real de ticketing al festivalului;
- premii și battle-uri sponsorizate de branduri;
- mai multe festivaluri (un folder de date pentru fiecare);
- date de aglomerare a cozilor din senzori sau scanări la intrare.

---

# Pentru dezvoltatori

## Rulare

```bash
npm install
cp .env.example .env   # VITE_USE_MOCKS=true: date simulate, fără server
npm run dev            # http://localhost:5173 (și pe IP-ul din rețea, pentru telefon)
```

Cu `VITE_USE_MOCKS=true` aplicația merge singură, cu boți simulați (colegi care răspund în chat, acceptă
cereri de prietenie și joacă battle-uri). Pentru serverul real, local:

```bash
npm run db:start       # Supabase local (Docker); scrie URL-ul și cheile
npm run db:reset       # migrațiile + seed-urile (hartă, program, întrebări, boți)
npm run functions      # Edge Functions, cu supabase/functions/.env
```

Apoi în `.env`: `VITE_USE_MOCKS=false`, `VITE_SUPABASE_URL` și `VITE_SUPABASE_ANON_KEY` din `supabase status`.

### În Docker

Construiește aplicația și o servește cu nginx, ca în producție (cu rutele SPA și cache corect pentru PWA):

```bash
docker compose up --build    # http://localhost:8080
```

Variabilele `VITE_*` intră în bundle la build: se schimbă în `docker-compose.yml`, la `args`.

## Structură

Fiecare parte a aplicației are folderul ei în `src/features/`. Lucrați în folderul vostru ca să nu
apară conflicte la merge:

| Folder | Ce conține |
|---|---|
| `src/features/user/` | onboarding (bilet, nume, artiști, întrebări despre tine), ecranul Profil, poza de profil, sesiunea |
| `src/features/map/` | ecranul hartă, cozile, markerele, butonul Scene |
| `src/features/tonight/` | sondajul „Pe cine vrei să vezi diseară?” și aglomerarea estimată la scene |
| `src/features/team/` | echipa, chatul echipei, profilul colegilor, prietenii și cererile, mesajele private, raportarea |
| `src/features/messages/` | tab-ul Mesaje: lista de conversații, grupul echipei, necititele |
| `src/features/battle/` | lobby, cele trei jocuri, battle-ul live, clasamente, proiectorul |

Fiecare folder are:
- `api.mock.<feature>.ts` și `api.supabase.<feature>.ts`: aceleași funcții, pe date simulate și pe server
  (le adună `src/services/api.mock.ts` și `src/services/api.supabase.ts`, după `VITE_USE_MOCKS`);
- `routes.tsx`: ecranele (le adună `src/main.tsx`).

**Date** (`src/data/`): pe festival, în `src/data/festivals/<id>/` (hartă, cozi, puncte de interes,
artiști, program, întrebări, întrebări cu poze); jocurile comune în `src/data/games/`. `npm run validate:data`
le verifică, iar `npm run seed:map`, `seed:lineup` și `seed:questions` le transformă în seed-uri SQL.

**Fișiere comune** (le schimbăm doar după ce ne înțelegem toate):
- `src/types.ts`, `src/services/api.ts`: contractele
- `src/components/`: butoane, iconițe, AppShell cu bara de jos
- `src/lib/`: Realtime cu polling de rezervă (`useLive`), actualizarea PWA
- `src/services/mock-utils.ts`: `delay`, `load`, `save`, `notImplemented`
- `package.json`, `vite.config.ts`, `index.html`

## Server: Edge Functions și funcții SQL

Logica de joc e în funcții SQL (RPC-uri `security definer`, apelate cu `supabase.rpc`), nu în Edge
Functions. Clientul doar propune, iar serverul verifică grupa, prietenia, timpul și regulile jocului înainte să
scrie ceva. Erorile au coduri fixe (`UNAUTHENTICATED`, `FORBIDDEN`, `BAD_INPUT`…) și un mesaj în română.

De ce funcții SQL:
- **Latență.** O Edge Function care doar ar apela RPC-ul adaugă un drum în plus și cold start-uri.
  Contează la battle, unde vrem sub 0.5 s diferență între telefoane și sub 1 s până la proiector.
- **Atomicitate.** Lock-urile (`pg_advisory_xact_lock`), `battle_next` idempotent (`for update`) și
  punctarea rulează în aceeași tranzacție cu scrierea, fără drumuri dus-întors.
- **Securitate.** Clientul nu are drept de scriere pe niciun tabel. Funcțiile primesc utilizatorul din
  `auth.uid()` (din JWT), nu din parametri. Sunt expuse doar RPC-urile publice; helper-ele interne
  (`match_user`, `battle_json`, `require_friend` etc.) au `revoke execute`.

Rămân Edge Functions doar unde e nevoie de un secret sau de un serviciu extern:
- `claim-ticket`, pentru `TICKET_SECRET` și verificarea HMAC (inclusiv reintrarea cu același bilet);
- `icebreaker`, pentru cheia LLM și timeout-ul de 6 s.

Principalele RPC-uri:

| Zonă | Funcții |
|---|---|
| Coadă și echipă | `join_queue`, `match_queue`, `get_match_proposals`, `respond_match_proposal` (acord unanim), `rename_team` |
| Chatul echipei | `get_team_messages`, `send_team_message` |
| Prieteni | `get_friends`, `send_friend_request`, `get_friend_requests`, `respond_friend_request`, `remove_friend`, `get_teammate_profile` |
| Mesaje private | `get_direct_messages` (le marchează citite), `send_direct_message` |
| Sondajul de la scene | `vote_tonight`, `tonight_crowd` (doar agregate) |
| Battle | `battle_challenge`, `battle_challenge_player`, `battle_respond`, `battle_question` (fără răspunsul corect), `submit_answer`, `battle_next` |

Live: Realtime pe `teams`, `team_members`, `team_messages`, `direct_messages` și `battles`, cu re-citire
periodică dacă websocket-ul pică (`src/lib/realtime.ts`).

## Teste

```bash
npm test                 # testele aplicației (Vitest)
npm run lint
npm run validate:data    # datele festivalurilor
```

Cu Supabase local pornit:

```bash
# testele SQL, fiecare într-o tranzacție anulată la final
for f in supabase/tests/*.sql; do docker exec -i supabase_db_queueup psql -U postgres -v ON_ERROR_STOP=1 -q < "$f"; done

npm run test:claim       # biletul și reintrarea (cere npm run functions)
npm run test:match       # potrivirea în echipe
npm run test:teammates   # profilul colegilor și cererile de prietenie
npm run test:chat        # chatul echipei și mesajele private, cu livrarea live
```

## Bilete

Semnătura e `HMAC-SHA256(<payload base64url>, TICKET_SECRET)` în hex. Mock-ul folosește secretul de
dezvoltare `queueup-dev-secret`.

```bash
npm run tickets
```

- scrie biletele din butonul „Bilet demo” în `src/features/user/data/demo-tickets.json`;
- face 10 bilete, `NB-01` … `NB-10` (Nibiru, 18+), în `tickets/` (ignorat de git): QR-uri în
  `tickets/index.html` (deschide pe laptop și scanează cu telefonul) și codurile în `tickets/bilete.txt`
  (de lipit la „Lipește codul”). Un bilet = un cont; același bilet pe alt telefon mută contul.

Fără `TICKET_SECRET` în `.env`, biletele se semnează cu secretul mock-ului. Pentru serverul real pune în
`.env` același `TICKET_SECRET` ca în Edge Function `claim-ticket` și rulează din nou comanda.

## Pozele pentru „Ghicește artistul”

Online, pozele se iau din bucket-ul public `artist-faces` din Supabase Storage (în mock, din
`public/artist-faces/`). Regulile pozelor (decupaj, WebP, sub 40 KB, nume = id-ul întrebării) sunt în
`supabase/README.md`. Le urci cu:

```bash
npm run upload:faces                    # pozele din public/artist-faces/
npm run upload:faces -- --check         # doar verifică ce lipsește online (fără cheie)
```

Are nevoie de `SUPABASE_URL` și `SUPABASE_SERVICE_ROLE_KEY` în `.env`. Folosiți doar poze pe care aveți
voie să le publicați (de exemplu din press kit-urile oficiale).

## Reset între demo-uri

```bash
npm run reset-demo            # local fără întrebări; online cere să scrii „reset”
```

Șterge utilizatorii reali (profiluri, bilete revendicate, poziții), echipele și battle-urile lor, raportările și
pozele de profil, apoi readuce cei 52 de boți în echipele din seed, cu scorurile pe 0. Totul e în funcția SQL
`reset_demo()` (doar `service_role`), deci scriptul face un singur apel. Are nevoie în `.env` de
`SUPABASE_URL` (sau `VITE_SUPABASE_URL`) și `SUPABASE_SERVICE_ROLE_KEY` (local: `npx supabase status`).

## Proiector

`/projector?festival=nibiru&group=18_plus` (grupa implicită `18_plus`): clasamentul live, battle-urile în
desfășurare și un QR mare spre aplicație, pe un ecran în landscape, fără login. `&url=https://…` schimbă adresa
din QR (util când proiectorul rulează pe `localhost`).

Pe mock, o provocare primită se poate simula din consola browserului: `__quMock.challenge()` (pe echipe) sau
`__quMock.challenge('solo')`.

## Online, de pe telefoane (Supabase cloud + Vercel)

Ca să deschideți aplicația de pe telefoane, de pe orice rețea, cu HTTPS (merge și camera pentru QR).

**1. Supabase (o singură dată)**

1. Creează un proiect pe [supabase.com](https://supabase.com) (planul gratuit ajunge pentru demo). Notează *Project ref* (din URL) și parola bazei de date.
2. În terminal:
   ```bash
   supabase login
   supabase link --project-ref <project-ref>
   ```
3. Un secret NOU pentru bilete (nu `queueup-dev-secret`, care e public în repo). Pune-l în `.env` la `TICKET_SECRET=` și în
   fișierul de secrete pentru funcții, împreună cu cheia Gemini (`GEMINI_API_KEY`):
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
4. Login anonim: în dashboard, Authentication → Sign In / Providers → **Allow anonymous sign-ins**.
   Nu folosi `supabase config push`: ar copia în cloud setările de dezvoltare din `config.jsonc`
   (fără confirmare pe email, fără MFA, site_url pe 127.0.0.1).
5. Baza de date, funcțiile și pozele:
   ```bash
   supabase db push --remote --include-seed
   supabase secrets set --env-file <fișier cu TICKET_SECRET și GEMINI_API_KEY>
   supabase functions deploy claim-ticket icebreaker
   npm run upload:faces           # cu SUPABASE_URL și SUPABASE_SERVICE_ROLE_KEY ale proiectului online
   ```

**La fiecare actualizare**

```bash
supabase db push --remote                                    # migrațiile noi
supabase db query --remote -f supabase/seeds/lineup.sql      # dacă s-a schimbat programul
supabase db query --remote -f supabase/seeds/questions.sql   # dacă s-au schimbat întrebările
supabase functions deploy claim-ticket                       # dacă s-a schimbat o funcție
```

Seed-urile nu intră singure cu `db push` (doar cu `--include-seed`); toate pot fi rulate din nou fără grijă.

**2. Bilete pentru echipă**

`npm run tickets` cu secretul nou în `.env` face 10 bilete, `NB-01` … `NB-10` (Nibiru, 18+, aceeași grupă), în `tickets/`: QR-uri în `index.html`, codurile în `bilete.txt`.
Deschide `tickets/index.html` pe laptop și scanați fiecare alt QR din aplicație.
Lista „Bilet demo” rămâne cea de mock (se rescrie doar cu secretul de dezvoltare).

**3. Vercel**

Proiectul e pe [vercel.com](https://vercel.com), cu variabilele:

| Variabilă | Valoare |
| --- | --- |
| `VITE_USE_MOCKS` | `false` |
| `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | cheia *anon / publishable* din Supabase → Project Settings → API |
| `VITE_DEMO_TICKETS` | `false` (biletele demo nu sunt semnate cu secretul nou) |

Publicăm din branch-ul `dev`, cu:

```bash
vercel deploy --prod
```

`vercel.json` trimite toate rutele la `index.html` și nu ține în cache `sw.js`, `manifest.webmanifest` și
`index.html`, ca telefoanele să ia versiunea nouă. Aplicația verifică singură o dată pe minut dacă există o
versiune nouă și se reîncarcă, dar nu cât ești în ecranul Battle sau în onboarding.

**Pe hartă:** îți tragi punctul în coada în care stai, apoi „Găsește echipă”. Ca să ajungeți în aceeași echipă, stați la
aceeași coadă fără boți de 18+ (de ex. Roata Panoramică). Colegii de echipă apar ca puncte cu nume; ghost mode te ascunde.

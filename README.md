# QueueUp

**Coada devine locul unde îți găsești gașca de festival.**

QueueUp transformă timpul pierdut la cozile de la festival (Beach, Please! și Nibiru) într-o experiență
socială: te potrivește cu oameni din aceeași coadă care ascultă aceeași muzică, iar apoi jucați
quiz-uri muzicale în echipă, în timp real.

🔗 **Încearcă aplicația:** https://queueup-alpha.vercel.app (de pe telefon; se poate instala pe ecranul principal)

| | |
|---|---|
| **Categoria** | Evenimente live mai reușite · mai multă implicare a fanilor |
| **Echipa** | Laura · Nicolae Bianca · VisVegetal |
| **Stare** | Prototip funcțional, online, pe server real (nu machetă) |

---

## 🎯 Impact: ce problemă rezolvăm

La festival stai mult la coadă: la intrare, la mâncare, la toalete, la roata panoramică. E timp pierdut,
iar mulți vin singuri sau în grupuri mici și nu cunosc pe nimeni.

| Pentru cine | Ce câștigă |
|---|---|
| **Fani** | Coada devine locul unde îți faci prieteni cu aceleași gusturi muzicale, în loc să stai pe telefon. |
| **Festival** | Fani mai implicați, cozi mai suportabile, oameni care vor să revină. |
| **Branduri și sponsori** | Battle-uri și premii sponsorizate; ecranul cu clasamentul live e spațiu natural de vizibilitate. |
| **Artiști și organizatori** | Afli ce artiști ascultă publicul, la fiecare coadă. |

## ✅ Funcționalitate: ce merge deja

1. **Biletul.** Scanezi codul QR de pe bilet cu camera (sau dintr-o poză). Biletul e semnat digital, deci
   nu poate fi falsificat, și ne spune festivalul și grupa de vârstă (14–15, 16–17, 18+).
2. **Profilul.** Alegi un nume și artiștii pe care îi asculți. Fără cont, fără parolă.
3. **Harta.** Vezi harta festivalului, cozile, cât de aglomerate sunt și unde stau echipele. Te pui la coadă
   trăgând punctul tău pe hartă.
4. **Echipa (2–6 oameni).**
   - Aplicația îți propune oameni din aceeași coadă și de aceeași vârstă, cu gusturi muzicale apropiate.
   - **Voi alegeți numele echipei**, iar **nimeni nu intră fără să accepte**. Dacă refuzi, nu ți se mai
     propune aceeași echipă.
   - Poți face echipă și cu prietenii, prin codul de prieten.
   - Primiți o **întrebare de spart gheața generată cu AI** și vedeți artiștii pe care îi aveți în comun.
5. **Battle.** Quiz muzical în timp real, între echipe sau 1 la 1. Alegeți câte întrebări și cât timp;
   runda se încheie când au răspuns toți. Clasamentul zilei arată câștigătorii.
6. **Proiectorul** (`/projector`). Pe ecranul mare din festival rulează live clasamentul echipelor.

## 💡 Originalitate: ce e nou

- Nu e încă o aplicație de festival cu program și hartă: e **socializare pe baza locului unde stai
  (aceeași coadă) și a muzicii comune**.
- Echipa se formează **doar cu acordul tuturor**, cu numele ales de membri.
- **AI** care scrie întrebări de început personalizate după artiștii echipei.
- Jocul leagă **telefonul din buzunar de ecranul mare** din festival, în timp real.

## 🏭 Aplicabilitate: de ce poate fi folosit la un festival real

- **Merge pe orice telefon**, fără instalare din App Store / Google Play (aplicație web instalabilă, PWA),
  și se descurcă și cu semnal slab.
- **Se leagă de bilete**: biletul e semnat criptografic și verificat pe server, deci se poate integra cu
  sistemul de ticketing al festivalului. Fiecare bilet poate fi folosit o singură dată.
- **Siguranță, ce cere orice organizator:**
  - grupele de vârstă sunt separate pe server: un minor nu ajunge în echipă sau la battle cu un adult;
  - copiii de 14–15 ani nu văd pozițiile nimănui pe hartă;
  - pe hartă îți vezi doar colegii de echipă; **ghost mode** te ascunde oricând;
  - buton de **raportare**;
  - telefonul nu poate scrie direct în baza de date: toate regulile sunt verificate pe server.
- **Se adaptează ușor:** harta, cozile și artiștii sunt date, nu cod. Biletele și întrebările merg deja pentru
  Beach, Please! și Nibiru; harta e gata pentru Nibiru, iar un festival nou înseamnă doar o hartă nouă.
- **Tehnologii folosite în industrie**, cu teste automate (vezi mai jos).

## 🛠️ Cu ce e construit

| Parte | Tehnologie |
|---|---|
| Aplicația | React 19 + TypeScript, Vite, Tailwind CSS, PWA |
| Harta | Leaflet, cu harta festivalului și coordonate proprii |
| Coduri QR | `html5-qrcode` (scanare), `qrcode` (generarea biletelor) |
| Server și bază de date | Supabase: PostgreSQL, autentificare anonimă, Realtime, reguli de acces pe rânduri (RLS) |
| Logica jocului | Funcții SQL pe server: potrivirea echipelor, battle-uri și punctaj, totul într-o singură tranzacție |
| Funcții pe server | Edge Functions: `claim-ticket` (verifică biletul), `icebreaker` (întrebarea AI) |
| AI | Google Gemini |
| Găzduire | Vercel (site) + Supabase Cloud (bază de date) |
| Calitate | Teste automate pentru aplicație (Vitest) și pentru server (teste SQL: securitate, echipe, battle, confidențialitate), teste cap-coadă, lint |

## 🎬 Demo în 3 minute

1. Scanezi un bilet de test de pe telefon (îl primiți de la noi la masă), alegi numele și artiștii.
2. Pe hartă, tragi punctul tău la o coadă.
3. **Găsește echipă** → scrii numele echipei → **Accept și intru** → apare întrebarea AI și artiștii comuni.
4. Pornești un **battle** și răspunzi la o întrebare.
5. Pe laptop, `/projector` arată clasamentul live.

## 🚀 Ce urmează

- integrare cu sistemul real de ticketing al festivalului;
- premii și battle-uri sponsorizate de branduri;
- mai multe festivaluri (o hartă nouă pentru fiecare);
- date de aglomerare a cozilor din senzori sau scanări la intrare.

---

# Pentru dezvoltatori


## Rulare

```bash
npm install
cp .env.example .env   # VITE_USE_MOCKS=true până la BE-08
npm run dev            # http://localhost:5173 (și pe IP-ul din rețea, pentru telefon)
```

### În Docker

Construiește aplicația și o servește cu nginx, ca în producție (cu rutele SPA și cache corect pentru PWA):

```bash
docker compose up --build    # http://localhost:8080
```

Variabilele `VITE_*` intră în bundle la build: se schimbă în `docker-compose.yml`, la `args`.

## Structură

Fiecare parte a aplicației are folderul ei în `src/features/`. Lucrați în folderul vostru ca să nu
apară conflicte la merge:

| Folder | Cine | Ce conține |
|---|---|---|
| `src/features/user/` | utilizator | onboarding (bilet, nume, artiști), ecranul „Eu”, sesiunea, biletele demo |
| `src/features/map/` | hartă (FE-05/06) | ecranul hartă, mock-ul pentru cozi și markere |
| `src/features/team/` | echipe (FE-07) | ecranul echipă, mock-ul pentru matching |
| `src/features/battle/` | battle (RT) | lobby, întrebări, clasament, mock-ul cu adversar simulat |

Fiecare folder are:
- `api.mock.<feature>.ts`: funcțiile voastre din mock (le adună `src/services/api.mock.ts`)
- `routes.tsx`: ecranele voastre (le adună `src/main.tsx`)

**Fișiere comune** (le schimbăm doar după ce ne înțelegem toate):
- `src/types.ts`, `src/services/api.ts`: contractele
- `src/components/`: butoane, chipuri, AppShell cu bara de jos
- `src/services/mock-utils.ts`: `delay`, `load`, `save`, `notImplemented`
- `package.json`, `vite.config.ts`, `index.html`
- `scripts/make-tickets.ts`: generează biletele demo (`src/features/user/data/demo-tickets.json`) și QR-urile de test (`tickets/`)

## Server: Edge Functions și funcții SQL

Planul tehnic pune join-queue, match-queue și battle-urile în Edge Functions. Le-am făcut funcții SQL
(RPC-uri `security definer`, apelate cu `supabase.rpc`). Regula din plan rămâne aceeași: clientul doar
propune, iar serverul verifică grupa, timpul și regulile jocului înainte să scrie ceva. Contractele
(request, response, codurile de eroare) sunt cele din plan.

De ce funcții SQL:
- **Latență.** O Edge Function care doar ar apela RPC-ul adaugă un drum în plus și cold start-uri.
  Contează la battle, unde planul cere sub 0.5 s diferență între telefoane și sub 1 s până la proiector.
- **Atomicitate.** Lock-ul pe coadă (`pg_advisory_xact_lock`), `battle_next` idempotent (`for update`) și
  punctarea rulează în aceeași tranzacție cu scrierea, fără drumuri dus-întors.
- **Securitate.** Clientul nu are drept de scriere pe niciun tabel. Funcțiile primesc utilizatorul din
  `auth.uid()` (din JWT), nu din parametri. Sunt expuse doar RPC-urile publice; helper-ele interne
  (`match_user`, `battle_json`, `jaccard` etc.) au `revoke execute`.

Rămân Edge Functions doar unde e nevoie de un secret sau de un serviciu extern:
- `claim-ticket`, pentru `TICKET_SECRET` și verificarea HMAC;
- `icebreaker`, pentru cheia LLM și timeout-ul de 6 s.

| Plan (Edge Function) | Implementare |
|---|---|
| `join-queue` | `join_queue(p_queue, p_x, p_y)` |
| `match-queue` | `match_queue(p_name)` creates a proposal; `get_match_proposals()` and `respond_match_proposal(p_proposal, p_accept)` handle unanimous consent |
| `rename-team` | `rename_team(p_name)` |
| `battle-challenge` / `battle-respond` | `battle_challenge(p_team)`, `battle_respond(p_battle, p_accept)` |
| `battle_question` | `battle_question(p_battle)` (fără câmpul `correct`) |
| `submit-answer` / `battle-next` | `submit_answer(p_battle, p_idx, p_choice)`, `battle_next(p_battle)` |

## Bilete

Semnătura e `HMAC-SHA256(<payload base64url>, TICKET_SECRET)` în hex. Mock-ul folosește secretul de
dezvoltare `queueup-dev-secret`.

```bash
npm run tickets
```

- scrie biletele din butonul „Bilet demo” în `src/features/user/data/demo-tickets.json`;
- face 10 bilete, `NB-01` … `NB-10` (Nibiru, 18+), în `tickets/` (ignorat de git): QR-uri în
  `tickets/index.html` (deschide pe laptop și scanează cu telefonul) și codurile în `tickets/bilete.txt`
  (de lipit la „Lipește codul”). Un bilet = un cont.

Fără `TICKET_SECRET` în `.env`, biletele se semnează cu secretul mock-ului. Pentru backend-ul real pune în
`.env` același `TICKET_SECRET` ca în Edge Function `claim-ticket` și rulează din nou comanda.

## Reset între demo-uri

```bash
npm run reset-demo            # local fără întrebări; online cere să scrii „reset”
```

Șterge utilizatorii reali (profiluri, bilete revendicate, poziții), echipele și battle-urile lor, raportările și
pozele de profil, apoi readuce cei 52 de boți în echipele din seed, cu scorurile pe 0. Totul e în funcția SQL
`reset_demo()` (doar `service_role`), deci scriptul face un singur apel. Are nevoie în `.env` de
`SUPABASE_URL` (sau `VITE_SUPABASE_URL`) și `SUPABASE_SERVICE_ROLE_KEY` (local: `npx supabase status`).
Seed-ul trebuie încărcat o dată după migrația `reset_demo` (`supabase db reset` local, `supabase db push
--include-seed` online), ca să existe snapshot-ul echipelor de boți (`demo_seed_members`).

## Proiector

`/projector?festival=nibiru&group=18_plus` (grupa implicită `18_plus`): clasamentul live, battle-urile în
desfășurare și un QR mare spre aplicație, pe un ecran în landscape, fără login. `&url=https://…` schimbă adresa
din QR (util când proiectorul rulează pe `localhost`).

Pe mock, o provocare primită se poate simula din consola browserului: `__quMock.challenge()` (pe echipe) sau
`__quMock.challenge('solo')`.

## Online, de pe telefoane (Supabase cloud + Vercel)

Ca să deschideți aplicația de pe iPhone-uri, de pe orice rețea, cu HTTPS (merge și camera pentru QR).

**1. Supabase (o singură dată)**

1. Creează un proiect pe [supabase.com](https://supabase.com) (planul gratuit ajunge). Notează *Project ref* (din URL) și parola bazei de date.
2. În terminal:
   ```bash
   supabase login
   supabase link --project-ref <project-ref>
   ```
3. Un secret NOU pentru bilete (nu `queueup-dev-secret`, care e public în repo). Pune-l în `.env` la `TICKET_SECRET=` și în
   fișierul de secrete pentru funcții, împreună cu cheia Gemini:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
4. Login anonim: în dashboard, Authentication → Sign In / Providers → **Allow anonymous sign-ins**.
   Nu folosi `supabase config push`: ar copia în cloud setările de dezvoltare din `config.jsonc`
   (fără confirmare pe email, fără MFA, site_url pe 127.0.0.1).
5. Baza de date și funcțiile:
   ```bash
   supabase db push --include-seed
   supabase secrets set --env-file <fișier cu TICKET_SECRET și GEMINI_API_KEY>
   supabase functions deploy claim-ticket icebreaker
   ```

**2. Bilete pentru echipă**

`npm run tickets` cu secretul nou în `.env` face 10 bilete, `NB-01` … `NB-10` (Nibiru, 18+, aceeași grupă), în `tickets/`: QR-uri în `index.html`, codurile în `bilete.txt`.
Deschide `tickets/index.html` pe laptop și scanați fiecare alt QR din aplicație. Același bilet pe alt telefon mută contul.
Lista „Bilet demo” rămâne cea de mock (se rescrie doar cu secretul de dezvoltare).

**3. Vercel**

Importă repo-ul de GitHub pe [vercel.com](https://vercel.com) (branch `dev`), cu variabilele:

| Variabilă | Valoare |
| --- | --- |
| `VITE_USE_MOCKS` | `false` |
| `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | cheia *anon / publishable* din Supabase → Project Settings → API |
| `VITE_DEMO_TICKETS` | `false` (biletele demo nu sunt semnate cu secretul nou) |

`vercel.json` trimite toate rutele la `index.html`. După fiecare push pe `dev`, Vercel publică din nou.

**Pe hartă:** îți tragi punctul în coada în care stai, apoi „Găsește echipă”. Ca să ajungeți în aceeași echipă, stați la
aceeași coadă fără boți de 18+ (de ex. Roata Panoramică). Colegii de echipă apar ca puncte cu nume; ghost mode te ascunde.

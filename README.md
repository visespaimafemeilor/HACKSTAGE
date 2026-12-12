# QueueUp

PWA pentru cozile de la festival (Beach, Please! și Nibiru): bilet → profil → hartă → echipă → battle.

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
- `scripts/make-tickets.mjs`: generează biletele demo în `src/features/user/data/demo-tickets.json`

## Bilete

Semnătura e `HMAC-SHA256(<payload base64url>, TICKET_SECRET)` în hex. Mock-ul folosește secretul de
dezvoltare `queueup-dev-secret`; pentru backend-ul real biletele se regenerează cu secretul adevărat:

```bash
TICKET_SECRET=... node scripts/make-tickets.mjs > src/features/user/data/demo-tickets.json
```

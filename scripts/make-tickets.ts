/**
 * make-tickets.ts — generează bilete QR semnate pentru demo și teste (BE-04 / PA-05).
 *
 * Formatul unui bilet:   QU1.<payload>.<semnătură>
 *   payload    = base64url( JSON {"f": festival, "bd": data nașterii, "tid": id bilet} )
 *   semnătură  = HMAC-SHA256( payload-ul codificat, TICKET_SECRET ), în hex
 *
 * Semnătura se calculează pe textul base64url (exact cum apare în bilet), nu pe JSON,
 * ca serverul să verifice aceleași caractere pe care le citește din QR.
 *
 * Rulare:  npm run tickets
 * Rezultat:
 *   - tickets/  (ignorat de git): câte un PNG per bilet, tickets.json și index.html
 *     (deschide index.html pe laptop și scanează QR-urile cu telefonul);
 *   - src/features/user/data/demo-tickets.json: biletele din butonul „Bilet demo” al aplicației.
 *
 * Secretul: TICKET_SECRET din .env. Dacă lipsește, se folosește secretul de dezvoltare
 * al mock-ului (queueup-dev-secret), ca biletele să meargă cu VITE_USE_MOCKS=true.
 * Pentru backend-ul real pune în .env același secret ca în Edge Function claim-ticket.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import QRCode from "qrcode";

// ---------- configurare ----------

const PREFIX = "QU1";
const OUT_DIR = path.resolve("tickets");
const FESTIVALS_FILE = path.resolve("src/features/user/data/festivals.json");
const DEMO_TICKETS_FILE = path.resolve("src/features/user/data/demo-tickets.json");
/** același secret ca DEV_TICKET_SECRET din src/features/user/api.mock.user.ts */
const DEV_TICKET_SECRET = "queueup-dev-secret";

type FestivalId = "beach-please" | "nibiru";
type AgeGroup = "14_15" | "16_17" | "18_plus";

interface Festival {
  id: FestivalId;
  name: string;
  /** prima zi de festival; vârsta se calculează la această dată */
  startsOn: string; // YYYY-MM-DD
  /** prefix pentru id-ul biletului */
  code: string;
}

const FESTIVAL_CODES: Record<FestivalId, string> = { "beach-please": "BP", nibiru: "NB" };

/** Festivalurile vin din același fișier pe care îl folosește aplicația, ca datele să nu difere. */
async function loadFestivals(): Promise<Festival[]> {
  const raw = JSON.parse(await readFile(FESTIVALS_FILE, "utf8")) as { id: FestivalId; name: string; starts_on: string }[];
  return raw.map((f) => ({ id: f.id, name: f.name, startsOn: f.starts_on, code: FESTIVAL_CODES[f.id] ?? f.id.slice(0, 2).toUpperCase() }));
}

/**
 * Personajele din butonul „Bilet demo” (aceleași ca în exemplul din planul tehnic).
 * Au id-uri fixe, ca biletele să rămână aceleași la fiecare rulare.
 */
const DEMO_PERSONAS: { label: string; f: FestivalId; bd: string; tid: string }[] = [
  { label: "Ana · 17 ani · Beach, Please!", f: "beach-please", bd: "2010-03-14", tid: "BP-0042" },
  { label: "Ioana · 15 ani · Beach, Please!", f: "beach-please", bd: "2012-05-01", tid: "BP-0101" },
  { label: "Vlad · 21 ani · Beach, Please!", f: "beach-please", bd: "2005-09-20", tid: "BP-0777" },
  { label: "Radu · 16 ani · Nibiru", f: "nibiru", bd: "2011-02-10", tid: "NB-0016" },
  { label: "Mara · 19 ani · Nibiru", f: "nibiru", bd: "2008-01-30", tid: "NB-0019" },
];

/**
 * Bilete pentru echipa QueueUp, ca să testăm aplicația online de pe telefoane: toate la Nibiru și toate 18+,
 * deci în aceeași grupă (doar așa puteți ajunge în aceeași echipă și vă vedeți pe hartă).
 * Fiecare om ia alt bilet: același bilet pe alt telefon mută contul pe telefonul nou.
 */
const TEAM_TICKET_COUNT = 20;
const TEAM_TICKETS: { label: string; bd: string; tid: string }[] = Array.from(
  { length: TEAM_TICKET_COUNT },
  (_, k) => {
    const i = k + 1;
    // ECH1–6 rămân identice cu cele generate înainte (2004-0i-1i); toate au 18+ la Nibiru.
    const month = String(((i - 1) % 12) + 1).padStart(2, "0");
    const day = String(10 + (((i - 1) % 18) + 1));
    return { label: `Echipa QueueUp ${i} · 18+ · Nibiru`, bd: `2004-${month}-${day}`, tid: `NB-ECH${i}` };
  },
);

/**
 * Ce bilete facem pentru fiecare festival. Vârsta e cea de la data de start a festivalului.
 * Cazurile „la limită” verifică faptul că serverul calculează vârsta pe zile, nu doar pe ani.
 */
const TICKET_SPECS: { label: string; birthDate: (startsOn: string) => string }[] = [
  { label: "14 ani", birthDate: (s) => yearsBefore(s, 14, 40) },
  { label: "15 ani", birthDate: (s) => yearsBefore(s, 15, 40) },
  { label: "16 ani", birthDate: (s) => yearsBefore(s, 16, 40) },
  { label: "17 ani", birthDate: (s) => yearsBefore(s, 17, 40) },
  { label: "17 ani, face 18 a doua zi", birthDate: (s) => yearsBefore(s, 18, -1) },
  { label: "18 ani fix în prima zi", birthDate: (s) => yearsBefore(s, 18, 0) },
  { label: "25 ani", birthDate: (s) => yearsBefore(s, 25, 40) },
  { label: "13 ani (sub vârsta minimă)", birthDate: (s) => yearsBefore(s, 13, 40) },
];

// ---------- formatul biletului ----------

interface TicketPayload {
  f: FestivalId;
  bd: string; // YYYY-MM-DD
  tid: string;
}

function sign(encodedPayload: string, secret: string): string {
  return createHmac("sha256", secret).update(encodedPayload).digest("hex");
}

export function encodeTicket(payload: TicketPayload, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${PREFIX}.${encoded}.${sign(encoded, secret)}`;
}

/** Aceeași verificare pe care o va face claim-ticket pe server. Întoarce payload-ul sau null. */
export function verifyTicket(ticket: string, secret: string): TicketPayload | null {
  const parts = ticket.trim().split(".");
  if (parts.length !== 3 || parts[0] !== PREFIX) return null;
  const [, encoded, signature] = parts;

  const expected = Buffer.from(sign(encoded, secret), "hex");
  const given = Buffer.from(signature, "hex");
  // comparație în timp constant, ca semnătura să nu poată fi ghicită caracter cu caracter
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

  try {
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as TicketPayload;
  } catch {
    return null;
  }
}

// ---------- vârstă (doar pentru etichete; serverul rămâne cel care decide) ----------

/** data cu `years` ani înainte de `date`, minus încă `extraDays` zile */
function yearsBefore(date: string, years: number, extraDays: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() - extraDays);
  return d.toISOString().slice(0, 10);
}

/** ani împliniți la data `on` — echivalentul lui age() din Postgres */
function ageOn(birthDate: string, on: string): number {
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [y, m, d] = on.split("-").map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

function ageGroup(age: number): AgeGroup | null {
  if (age < 14) return null;
  if (age <= 15) return "14_15";
  if (age <= 17) return "16_17";
  return "18_plus";
}

// ---------- generare ----------

interface TicketRecord {
  tid: string;
  festival: FestivalId;
  festivalName: string;
  label: string;
  birthDate: string;
  ageAtFestival: number;
  expectedGroup: AgeGroup | "REJECTED";
  expectedResult: "OK" | "INVALID_TICKET";
  ticket: string;
  png: string;
}

function readSecret(): string {
  const secret = process.env.TICKET_SECRET?.trim();
  if (!secret) {
    console.log(`TICKET_SECRET nu e setat: folosesc secretul de dezvoltare al mock-ului („${DEV_TICKET_SECRET}”).\n`);
    return DEV_TICKET_SECRET;
  }
  if (secret.length < 32) {
    console.error("TICKET_SECRET e prea scurt (minimum 32 de caractere).");
    process.exit(1);
  }
  console.log("Folosesc TICKET_SECRET din .env. Biletele vor merge doar pe backend-ul cu același secret, nu pe mock.\n");
  return secret;
}

async function main() {
  const secret = readSecret();
  const festivals = await loadFestivals();
  await rm(OUT_DIR, { recursive: true, force: true });

  const records: TicketRecord[] = [];

  for (const fest of festivals) {
    const dir = path.join(OUT_DIR, fest.id);
    await mkdir(dir, { recursive: true });

    for (const p of DEMO_PERSONAS.filter((x) => x.f === fest.id)) {
      const ticket = encodeTicket({ f: p.f, bd: p.bd, tid: p.tid }, secret);
      records.push(await saveTicket(dir, fest, p.tid, `Demo: ${p.label}`, p.bd, ageOn(p.bd, fest.startsOn), ticket, "OK"));
    }

    if (fest.id === "nibiru") {
      for (const t of TEAM_TICKETS) {
        const ticket = encodeTicket({ f: fest.id, bd: t.bd, tid: t.tid }, secret);
        records.push(await saveTicket(dir, fest, t.tid, t.label, t.bd, ageOn(t.bd, fest.startsOn), ticket, "OK"));
      }
    }

    let n = 0;
    for (const spec of TICKET_SPECS) {
      n++;
      const tid = `${fest.code}-${String(n).padStart(4, "0")}`;
      const bd = spec.birthDate(fest.startsOn);
      const age = ageOn(bd, fest.startsOn);
      const ticket = encodeTicket({ f: fest.id, bd, tid }, secret);
      records.push(await saveTicket(dir, fest, tid, spec.label, bd, age, ticket, "OK"));
    }

    // Bilet falsificat: un bilet real de 15 ani, cu data nașterii schimbată ca să pară 25 de ani;
    // semnătura e cea veche, deci nu se mai potrivește.
    // claim-ticket trebuie să răspundă INVALID_TICKET.
    n++;
    const tid = `${fest.code}-${String(n).padStart(4, "0")}`;
    const realBd = yearsBefore(fest.startsOn, 15, 40);
    const real = encodeTicket({ f: fest.id, bd: realBd, tid }, secret);
    const fakeBd = yearsBefore(fest.startsOn, 25, 40);
    const fakePayload = Buffer.from(JSON.stringify({ f: fest.id, bd: fakeBd, tid }), "utf8").toString("base64url");
    const forged = `${PREFIX}.${fakePayload}.${real.split(".")[2]}`;
    records.push(
      await saveTicket(dir, fest, tid, "FALSIFICAT (15 ani modificat în 25)", fakeBd, ageOn(fakeBd, fest.startsOn), forged, "INVALID_TICKET"),
    );
  }

  selfCheck(records, secret);

  await writeFile(path.join(OUT_DIR, "tickets.json"), JSON.stringify(records, null, 2) + "\n");
  await writeFile(path.join(OUT_DIR, "index.html"), await renderHtml(records));

  // Biletele pentru butonul „Bilet demo” din onboarding (citite de Onboarding.tsx). Doar cu secretul de
  // dezvoltare: mock-ul le verifică în browser cu el, iar un secret real nu are ce căuta în bundle.
  const writeDemo = secret === DEV_TICKET_SECRET;
  if (writeDemo) {
    const demo = DEMO_PERSONAS.map((p) => ({ label: p.label, ticket: encodeTicket({ f: p.f, bd: p.bd, tid: p.tid }, secret) }));
    await writeFile(DEMO_TICKETS_FILE, JSON.stringify(demo, null, 2) + "\n");
  }

  console.table(
    records.map((r) => ({ bilet: r.tid, festival: r.festival, "data nașterii": r.birthDate, vârstă: r.ageAtFestival, grupă: r.expectedGroup, rezultat: r.expectedResult, descriere: r.label })),
  );
  console.log(`\n${records.length} bilete în ${path.relative(process.cwd(), OUT_DIR)}${path.sep}`);
  console.log(
    writeDemo
      ? `Biletele pentru „Bilet demo” au fost scrise în ${path.relative(process.cwd(), DEMO_TICKETS_FILE)}.`
      : `Secret real: ${path.relative(process.cwd(), DEMO_TICKETS_FILE)} a rămas neschimbat (e pentru mock).`,
  );
  console.log(`Deschide ${path.join("tickets", "index.html")} în browser și scanează QR-urile cu telefonul.`);
}

async function saveTicket(
  dir: string,
  fest: Festival,
  tid: string,
  label: string,
  birthDate: string,
  age: number,
  ticket: string,
  expectedResult: TicketRecord["expectedResult"],
): Promise<TicketRecord> {
  const file = path.join(dir, `${tid}.png`);
  await QRCode.toFile(file, ticket, { errorCorrectionLevel: "M", margin: 2, width: 512 });
  return {
    tid,
    festival: fest.id,
    festivalName: fest.name,
    label,
    birthDate,
    ageAtFestival: age,
    expectedGroup: expectedResult === "INVALID_TICKET" ? "REJECTED" : (ageGroup(age) ?? "REJECTED"),
    expectedResult,
    ticket,
    png: path.relative(OUT_DIR, file).split(path.sep).join("/"),
  };
}

/** Verifică biletele generate cu aceeași funcție pe care o va folosi serverul. */
function selfCheck(records: TicketRecord[], secret: string) {
  for (const r of records) {
    const ok = verifyTicket(r.ticket, secret) !== null;
    if (ok !== (r.expectedResult === "OK")) {
      throw new Error(`Verificarea a eșuat pentru ${r.tid}: așteptat ${r.expectedResult}, obținut ${ok ? "OK" : "INVALID"}`);
    }
  }
  const wrongSecret = verifyTicket(records[0].ticket, secret + "x");
  if (wrongSecret !== null) throw new Error("Un bilet a trecut verificarea cu alt secret.");
  console.log("Verificare semnături: OK (biletele valide trec, cel falsificat și secretul greșit sunt respinse)\n");
}

async function renderHtml(records: TicketRecord[]): Promise<string> {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const cards = await Promise.all(
    records.map(async (r) => {
      const img = await QRCode.toDataURL(r.ticket, { errorCorrectionLevel: "M", margin: 2, width: 320 });
      const bad = r.expectedResult !== "OK" || r.expectedGroup === "REJECTED";
      return `<figure class="${bad ? "bad" : ""}">
  <img src="${img}" alt="QR ${esc(r.tid)}">
  <figcaption><b>${esc(r.tid)}</b> · ${esc(r.festivalName)}<br>${esc(r.label)}<br>
  născut ${esc(r.birthDate)} · grupă: <b>${esc(r.expectedGroup)}</b></figcaption>
</figure>`;
    }),
  );
  return `<!DOCTYPE html>
<html lang="ro">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>QueueUp — bilete demo</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 24px; background: #f6f6f4; color: #1d1d1b; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  p { margin: 0 0 20px; color: #555; }
  main { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 16px; }
  figure { margin: 0; background: #fff; border: 1px solid #ddd; border-radius: 10px; padding: 12px; text-align: center; }
  figure.bad { border-color: #c0392b; background: #fdf1ef; }
  img { width: 100%; max-width: 240px; image-rendering: pixelated; }
  figcaption { font-size: 13px; line-height: 1.5; }
</style>
</head>
<body>
<h1>QueueUp — bilete demo</h1>
<p>Generate ${new Date().toLocaleString("ro-RO")}. Cardurile roșii trebuie respinse de server.</p>
<main>
${cards.join("\n")}
</main>
</body>
</html>
`;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

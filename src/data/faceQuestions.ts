/**
 * Regulile pentru întrebările „Ghicește artistul” (face-questions.json), în afară de schema zod:
 * le folosesc npm run validate:data și testele. Fără fs, ca să meargă și în browser / vitest.
 */
import type { Artist, Lineup, Question } from './schemas';

/** Erorile dintr-un set de întrebări cu poze; listă goală = totul e în regulă. */
export function checkFaceQuestions(festival: string, questions: Question[], artists: Artist[], lineup: Lineup): string[] {
  const errors: string[] = [];
  const name = new Map(artists.map((a) => [a.id, a.name]));
  const onLineup = new Set(lineup.lineup.map((l) => l.artist_id));
  const lineupNames = new Set([...onLineup].map((id) => name.get(id)));
  const ids = new Set<string>();

  for (const q of questions) {
    const where = `face ${q.id}`;
    if (ids.has(q.id)) errors.push(`${where}: id duplicat`);
    ids.add(q.id);
    if (q.kind !== 'face') errors.push(`${where}: kind trebuie să fie "face"`);
    if (new Set(q.options).size !== 4) errors.push(`${where}: opțiuni duplicate`);
    // fișierul poartă id-ul întrebării, nu numele artistului (anti-trișat)
    if (q.image !== `${festival}/${q.id}.webp`) errors.push(`${where}: image trebuie să fie "${festival}/${q.id}.webp"`);
    if (!q.artist_id || !onLineup.has(q.artist_id)) {
      errors.push(`${where}: artist_id "${q.artist_id}" nu e în lineup.json`);
      continue;
    }
    if (q.options[q.correct] !== name.get(q.artist_id)) {
      errors.push(`${where}: varianta corectă ("${q.options[q.correct]}") nu e ${name.get(q.artist_id)}`);
    }
    for (const o of q.options) if (!lineupNames.has(o)) errors.push(`${where}: varianta "${o}" nu e un artist din lineup`);
  }
  return errors;
}

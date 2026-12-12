import { ApiError } from '../../types';

const MESSAGES: Record<string, string> = {
  NOT_IN_POLYGON: 'Punctul nu e în zona cozii. Atinge chiar zona colorată.',
  WRONG_FESTIVAL: 'Coada asta nu e în festivalul tău.',
  NOT_IN_QUEUE: 'Intră întâi într-o coadă de pe hartă.',
  ALREADY_IN_TEAM: 'Ești deja într-o echipă.',
  BAD_INPUT: 'Ceva n-a mers. Încearcă din nou.',
  FORBIDDEN: 'Acțiune nepermisă.',
  UNAUTHENTICATED: 'Sesiunea a expirat. Scanează din nou biletul.',
  NOT_IMPLEMENTED: 'Funcția nu e gata încă.',
};

export function errorText(e: unknown): string {
  if (e instanceof ApiError) return MESSAGES[e.code] ?? e.message;
  return 'Nu avem conexiune. Încearcă din nou.';
}

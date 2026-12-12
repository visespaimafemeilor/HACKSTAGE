import { describe, expect, it } from 'vitest';
import { escapeHtml, safeImageUrl } from './htmlSafe';

describe('htmlSafe (nume și poze de la alți utilizatori, în HTML-ul markerelor)', () => {
  it('un nume cu HTML nu devine cod', () => {
    expect(escapeHtml('<img src=x onerror=alert(1)>"\'&')).toBe('&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;');
  });

  it('acceptă doar URL-uri de imagini', () => {
    expect(safeImageUrl('https://x.supabase.co/storage/v1/object/public/avatars/u/a.jpg')).toContain('https://');
    expect(safeImageUrl('data:image/jpeg;base64,AAAA')).toContain('data:image/jpeg');
    expect(safeImageUrl('javascript:alert(1)')).toBeNull();
    expect(safeImageUrl('data:text/html,<script>')).toBeNull();
    expect(safeImageUrl(null)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { apiErrorSchema } from './errors.js';

describe('apiErrorSchema', () => {
  it('accepte une erreur bien formée', () => {
    const parsed = apiErrorSchema.safeParse({
      error: { code: 'NOT_FOUND', message: 'Introuvable.', details: {} },
    });
    expect(parsed.success).toBe(true);
  });

  it('rejette un code inconnu', () => {
    const parsed = apiErrorSchema.safeParse({
      error: { code: 'NOPE', message: 'x', details: {} },
    });
    expect(parsed.success).toBe(false);
  });
});

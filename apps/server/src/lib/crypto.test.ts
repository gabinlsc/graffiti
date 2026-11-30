import { describe, expect, it } from 'vitest';
import { maskEmail, randomToken, sha256Hex } from './crypto.js';

describe('crypto', () => {
  it('génère des jetons base64url de 43 caractères, tous différents', () => {
    const tokens = new Set(Array.from({ length: 100 }, randomToken));
    expect(tokens.size).toBe(100);
    for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('calcule une empreinte SHA-256 hexadécimale stable', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('masque les emails', () => {
    expect(maskEmail('jean.dupont@exemple.fr')).toBe('j***@exemple.fr');
    expect(maskEmail('invalide')).toBe('***');
  });
});

import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './passwords.js';

describe('passwords', () => {
  it('hache en argon2id et vérifie', async () => {
    const hash = await hashPassword('béton brut sous la lune');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'béton brut sous la lune')).toBe(true);
    expect(await verifyPassword(hash, 'mauvais mot de passe')).toBe(false);
  });

  it('refuse toujours quand le compte n’existe pas', async () => {
    expect(await verifyPassword(null, 'compte-inexistant-temps-constant')).toBe(false);
  });

  it('refuse une empreinte corrompue sans lever d’exception', async () => {
    expect(await verifyPassword('pas-une-empreinte', 'x')).toBe(false);
  });
});

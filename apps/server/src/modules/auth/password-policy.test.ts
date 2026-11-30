import { describe, expect, it } from 'vitest';
import { weakPasswordReason } from './password-policy.js';

const context = { pseudo: 'street_nacre', email: 'jean.dupont@exemple.fr' };

describe('weakPasswordReason', () => {
  it('accepte une phrase de passe correcte', () => {
    expect(weakPasswordReason('béton brut sous la lune', context)).toBeNull();
    expect(weakPasswordReason('Kx9!vRm2#pQ', context)).toBeNull();
  });

  it('refuse les mots de passe courants, même décorés', () => {
    for (const password of [
      '1234567890',
      'AZERTYUIOP',
      'Motdepasse2024!',
      'P@ssw0rd!!123',
      'soleil123456',
    ]) {
      expect(weakPasswordReason(password, context), password).not.toBeNull();
    }
  });

  it('refuse les mots de passe trop répétitifs', () => {
    expect(weakPasswordReason('abababababab', context)).not.toBeNull();
  });

  it('refuse un mot de passe qui contient le pseudo ou l’email', () => {
    expect(weakPasswordReason('Street_Nacre!2026', context)).not.toBeNull();
    expect(weakPasswordReason('xx-jean.dupont-xx', context)).not.toBeNull();
  });
});

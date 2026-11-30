import { describe, expect, it } from 'vitest';
import { emailSchema, loginBodySchema, passwordSchema, pseudoSchema } from './auth.js';

describe('pseudoSchema', () => {
  it('accepte les pseudos valides', () => {
    for (const pseudo of ['abc', 'street_nacre', 'Bleu-Rade-75', 'a'.repeat(20)]) {
      expect(pseudoSchema.safeParse(pseudo).success, pseudo).toBe(true);
    }
  });

  it('refuse longueur, caractères et pseudos réservés', () => {
    for (const pseudo of [
      'ab',
      'a'.repeat(21),
      'élan',
      'deux mots',
      'ADMIN',
      'Modo',
      'OpenGraffiti',
    ]) {
      expect(pseudoSchema.safeParse(pseudo).success, pseudo).toBe(false);
    }
  });
});

describe('emailSchema', () => {
  it('normalise en minuscules et sans espaces', () => {
    expect(emailSchema.parse('  Jean.Dupont@Exemple.FR ')).toBe('jean.dupont@exemple.fr');
  });

  it('refuse une adresse invalide', () => {
    expect(emailSchema.safeParse('pas-une-adresse').success).toBe(false);
  });
});

describe('passwordSchema / loginBodySchema', () => {
  it('impose une longueur minimale et maximale', () => {
    expect(passwordSchema.safeParse('court').success).toBe(false);
    expect(passwordSchema.safeParse('x'.repeat(129)).success).toBe(false);
    expect(passwordSchema.safeParse('une phrase de passe').success).toBe(true);
  });

  it('exige les deux champs de connexion', () => {
    expect(loginBodySchema.safeParse({ login: ' ', password: 'x' }).success).toBe(false);
  });
});

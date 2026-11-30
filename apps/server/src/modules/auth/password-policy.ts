import { COMMON_PASSWORDS, COMMON_WORDS } from './common-passwords.js';

const LEET: Record<string, string> = {
  '@': 'a',
  '4': 'a',
  '0': 'o',
  '3': 'e',
  '1': 'i',
  $: 's',
  '5': 's',
  '7': 't',
};

/**
 * Racines possibles d'un mot de passe, pour reconnaître un mot courant décoré :
 * « Motdepasse2024! » → « motdepasse », « P@ssw0rd!!123 » → « password ».
 */
function rootWords(lower: string): string[] {
  const lettersOnly = lower.replace(/[^a-z]/g, '');
  // On retire chiffres et symboles en bordure, puis on décode le « leet » restant.
  const core = lower.replace(/^[^a-z@$]+/, '').replace(/[^a-z]+$/, '');
  const decoded = core.replace(/[@4031$57]/g, (char) => LEET[char] ?? char).replace(/[^a-z]/g, '');
  return [lettersOnly, decoded];
}

export interface PasswordContext {
  pseudo: string;
  email: string;
}

/**
 * Vérifie qu'un mot de passe (déjà conforme en longueur) n'est pas trivial.
 * Renvoie un message d'explication en français, ou null s'il est accepté.
 */
export function weakPasswordReason(password: string, context: PasswordContext): string | null {
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) {
    return 'Ce mot de passe fait partie des plus utilisés. Choisis-en un autre.';
  }
  if (rootWords(lower).some((root) => COMMON_WORDS.includes(root))) {
    return 'Ce mot de passe est trop courant, même avec des chiffres ou des symboles.';
  }
  if (new Set(password).size < 4) {
    return 'Ce mot de passe contient trop peu de caractères différents.';
  }
  const pseudo = context.pseudo.toLowerCase();
  const localPart = context.email.toLowerCase().split('@')[0] ?? '';
  if (
    (pseudo.length >= 3 && lower.includes(pseudo)) ||
    (localPart.length >= 3 && lower.includes(localPart))
  ) {
    return 'Le mot de passe ne doit pas contenir ton pseudo ni ton adresse email.';
  }
  return null;
}

import type { z } from 'zod';

/** Erreurs par champ, à partir des problèmes de validation Zod (premier message par champ). */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? '');
    errors[key] ??= issue.message;
  }
  return errors;
}

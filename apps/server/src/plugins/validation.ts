import type { z } from 'zod';
import { AppError } from './errors.js';

/** Valide une entrée (paramètres, requête, corps) et lève une 400 lisible en cas d'échec. */
export function parseInput<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Requête invalide.', {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
  return parsed.data;
}

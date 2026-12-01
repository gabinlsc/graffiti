import { z } from 'zod';

/** Codes d'erreur stables renvoyés par l'API. */
export const ERROR_CODES = [
  'BAD_REQUEST',
  'VALIDATION_FAILED',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'INVALID_CREDENTIALS',
  'EMAIL_NOT_VERIFIED',
  'ACCOUNT_BANNED',
  'PSEUDO_TAKEN',
  'EMAIL_TAKEN',
  'WEAK_PASSWORD',
  'TOKEN_INVALID',
  'ORIGIN_REJECTED',
  'WALL_LOCKED',
  'WALL_NOT_FREE',
  'LOCK_LIMIT',
  'LOCK_HELD_ELSEWHERE',
  'LOCK_INVALID',
  'DRAFT_CONFLICT',
  'NOTHING_TO_PUBLISH',
  'RENDER_FAILED',
  'PAYLOAD_TOO_LARGE',
  'OWN_GRAFF',
  'SELF_ACTION',
  'INTERNAL_ERROR',
] as const;

export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

/** Format unique des réponses d'erreur de l'API. */
export const apiErrorSchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    details: z.record(z.string(), z.unknown()),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

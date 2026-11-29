import type { ApiError, ErrorCode } from '@opengraffiti/shared';
import type { FastifyError, FastifyInstance } from 'fastify';

/** Erreur métier portant un code stable et un statut HTTP. */
export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: ErrorCode,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'AppError';
  }
}

function body(code: ErrorCode, message: string, details: Record<string, unknown> = {}): ApiError {
  return { error: { code, message, details } };
}

function codeFromStatus(status: number): ErrorCode {
  switch (status) {
    case 400:
      return 'BAD_REQUEST';
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 413:
      return 'PAYLOAD_TOO_LARGE';
    case 429:
      return 'RATE_LIMITED';
    default:
      return 'INTERNAL_ERROR';
  }
}

/**
 * Uniformise toutes les erreurs au format `{ error: { code, message, details } }`.
 * Les erreurs inattendues sont journalisées et masquées au client.
 */
export function registerErrorHandling(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) => {
    void reply
      .status(404)
      .send(body('NOT_FOUND', `Route introuvable : ${request.method} ${request.url}`));
  });

  app.setErrorHandler((error: FastifyError | AppError, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send(body(error.code, error.message, error.details));
    }

    const status = error.statusCode ?? 500;
    if (status >= 500) {
      request.log.error({ err: error }, 'Erreur interne');
      return reply
        .status(500)
        .send(body('INTERNAL_ERROR', 'Une erreur inattendue est survenue. Réessaie plus tard.'));
    }

    if (error.validation) {
      return reply
        .status(400)
        .send(body('VALIDATION_FAILED', 'Requête invalide.', { issues: error.validation }));
    }

    return reply.status(status).send(body(codeFromStatus(status), error.message));
  });
}

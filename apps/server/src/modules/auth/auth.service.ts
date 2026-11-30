import type { MeUser, RegisterBody } from '@opengraffiti/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { Env } from '../../config/env.js';
import type { Database } from '../../db/prisma.js';
import { Prisma, type User } from '../../generated/prisma/client.js';
import { type Clock, DAY, HOUR } from '../../lib/clock.js';
import { maskEmail } from '../../lib/crypto.js';
import type { Mailer } from '../../mail/mailer.js';
import { resetPasswordMessage, verifyEmailMessage } from '../../mail/templates.js';
import { bannedError, isBanned } from '../../plugins/auth.js';
import { AppError } from '../../plugins/errors.js';
import { weakPasswordReason } from './password-policy.js';
import { hashPassword, verifyPassword } from './passwords.js';
import type { SessionService } from './sessions.js';
import { consumeEmailToken, issueEmailToken, peekEmailToken } from './tokens.js';

export const EMAIL_VERIFY_TTL_MS = DAY;
export const PASSWORD_RESET_TTL_MS = HOUR;

export function toMeUser(user: User): MeUser {
  return {
    id: user.id,
    pseudo: user.pseudo,
    email: user.email,
    emailVerified: user.emailVerifiedAt !== null,
    role: user.role,
    createdAt: user.createdAt.toISOString(),
  };
}

export interface AuthServiceDeps {
  db: Database;
  sessions: SessionService;
  mailer: Mailer;
  clock: Clock;
  env: Env;
  log: FastifyBaseLogger;
}

const INVALID_TOKEN = () => new AppError(400, 'TOKEN_INVALID', 'Ce lien est invalide ou a expiré.');

export class AuthService {
  constructor(private readonly deps: AuthServiceDeps) {}

  private link(path: string, token: string): string {
    const url = new URL(path, this.deps.env.WEB_ORIGIN);
    url.searchParams.set('jeton', token);
    return url.toString();
  }

  /** Un échec d'envoi ne bloque pas le parcours : l'utilisateur peut redemander un lien. */
  private async sendSafely(send: () => Promise<void>, user: User, kind: string): Promise<void> {
    try {
      await send();
    } catch (error) {
      this.deps.log.error(
        { err: error, userId: user.id, to: maskEmail(user.email), kind },
        'Email non envoyé',
      );
    }
  }

  private async sendVerification(user: User): Promise<void> {
    const token = await issueEmailToken(
      this.deps.db,
      user.id,
      'EMAIL_VERIFY',
      EMAIL_VERIFY_TTL_MS,
      this.deps.clock(),
    );
    const link = this.link('/verifier-email', token);
    await this.sendSafely(
      () => this.deps.mailer.send(verifyEmailMessage(user.email, user.pseudo, link)),
      user,
      'verify',
    );
  }

  async register(body: RegisterBody): Promise<User> {
    const weak = weakPasswordReason(body.password, body);
    if (weak !== null) throw new AppError(400, 'WEAK_PASSWORD', weak);

    const pseudoLower = body.pseudo.toLowerCase();
    const [pseudoTaken, emailTaken] = await Promise.all([
      this.deps.db.user.findUnique({ where: { pseudoLower }, select: { id: true } }),
      this.deps.db.user.findUnique({ where: { email: body.email }, select: { id: true } }),
    ]);
    if (pseudoTaken !== null) throw pseudoTakenError();
    if (emailTaken !== null) throw emailTakenError();

    let user: User;
    try {
      user = await this.deps.db.user.create({
        data: {
          pseudo: body.pseudo,
          pseudoLower,
          email: body.email,
          passwordHash: await hashPassword(body.password),
          createdAt: this.deps.clock(),
        },
      });
    } catch (error) {
      // Deux inscriptions simultanées : la contrainte d'unicité tranche.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const target = JSON.stringify(error.meta ?? {});
        throw target.includes('email') ? emailTakenError() : pseudoTakenError();
      }
      throw error;
    }
    this.deps.log.info({ userId: user.id, to: maskEmail(user.email) }, 'Compte créé');
    await this.sendVerification(user);
    return user;
  }

  /** Connexion par pseudo (insensible à la casse) ou email. Message d'erreur identique dans tous les cas. */
  async login(login: string, password: string): Promise<User> {
    const lower = login.toLowerCase();
    const user = await this.deps.db.user.findFirst({
      where: lower.includes('@') ? { email: lower } : { pseudoLower: lower },
    });
    const ok = await verifyPassword(user?.passwordHash ?? null, password);
    if (user === null || !ok) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Pseudo, email ou mot de passe incorrect.');
    }
    if (isBanned(user, this.deps.clock())) throw bannedError(user);
    return user;
  }

  async resendVerification(user: User): Promise<void> {
    if (user.emailVerifiedAt !== null) return;
    await this.sendVerification(user);
  }

  async verifyEmail(token: string): Promise<void> {
    const now = this.deps.clock();
    const userId = await consumeEmailToken(this.deps.db, token, 'EMAIL_VERIFY', now);
    if (userId === null) throw INVALID_TOKEN();
    await this.deps.db.user.updateMany({
      where: { id: userId, emailVerifiedAt: null },
      data: { emailVerifiedAt: now },
    });
  }

  /** Toujours silencieux : on ne révèle jamais si une adresse a un compte. */
  async forgotPassword(email: string): Promise<void> {
    const user = await this.deps.db.user.findUnique({ where: { email } });
    if (user === null) return;
    const token = await issueEmailToken(
      this.deps.db,
      user.id,
      'PASSWORD_RESET',
      PASSWORD_RESET_TTL_MS,
      this.deps.clock(),
    );
    const link = this.link('/reinitialiser-mot-de-passe', token);
    await this.sendSafely(
      () => this.deps.mailer.send(resetPasswordMessage(user.email, user.pseudo, link)),
      user,
      'reset',
    );
  }

  /**
   * Nouveau mot de passe via lien email. On vérifie la robustesse avant de consommer le jeton
   * (un mot de passe refusé ne grille pas le lien), puis, en une transaction : jeton consommé,
   * mot de passe changé, email considéré comme vérifié, toutes les sessions fermées.
   */
  async resetPassword(token: string, password: string): Promise<void> {
    const now = this.deps.clock();
    const userId = await peekEmailToken(this.deps.db, token, 'PASSWORD_RESET', now);
    if (userId === null) throw INVALID_TOKEN();
    const user = await this.deps.db.user.findUniqueOrThrow({ where: { id: userId } });
    const weak = weakPasswordReason(password, user);
    if (weak !== null) throw new AppError(400, 'WEAK_PASSWORD', weak);
    const passwordHash = await hashPassword(password);

    await this.deps.db.$transaction(async (tx) => {
      const consumed = await consumeEmailToken(tx, token, 'PASSWORD_RESET', now);
      if (consumed !== userId) throw INVALID_TOKEN();
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash, emailVerifiedAt: user.emailVerifiedAt ?? now },
      });
      await tx.session.deleteMany({ where: { userId } });
    });
    this.deps.log.info({ userId }, 'Mot de passe réinitialisé, sessions fermées');
  }
}

function pseudoTakenError(): AppError {
  return new AppError(409, 'PSEUDO_TAKEN', 'Ce pseudo est déjà pris.');
}

function emailTakenError(): AppError {
  return new AppError(409, 'EMAIL_TAKEN', 'Un compte existe déjà avec cette adresse email.');
}

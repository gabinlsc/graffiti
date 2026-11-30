import type { FastifyBaseLogger } from 'fastify';
import { createTransport } from 'nodemailer';
import type { Env } from '../config/env.js';
import { maskEmail } from '../lib/crypto.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/**
 * Transport de développement : écrit l'email sur la sortie standard (hors des logs structurés,
 * qui ne contiennent jamais d'adresse complète ni de lien secret).
 */
export class ConsoleMailer implements Mailer {
  constructor(
    private readonly write: (text: string) => void = (text) => process.stdout.write(text),
  ) {}

  send(message: MailMessage): Promise<void> {
    this.write(
      [
        '',
        '──────── Email (transport console) ────────',
        `À : ${message.to}`,
        `Objet : ${message.subject}`,
        '',
        message.text,
        '───────────────────────────────────────────',
        '',
      ].join('\n'),
    );
    return Promise.resolve();
  }
}

/** Transport de test : garde les emails en mémoire pour les assertions. */
export class MemoryMailer implements Mailer {
  readonly sent: MailMessage[] = [];

  send(message: MailMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }

  /** Dernier lien envoyé à une adresse. */
  lastLinkTo(to: string): string | null {
    const message = this.sent.filter((m) => m.to === to).at(-1);
    return message?.text.match(/https?:\/\/\S+/)?.[0] ?? null;
  }
}

export class SmtpMailer implements Mailer {
  private readonly transport;

  constructor(
    smtpUrl: string,
    private readonly from: string,
    private readonly log: FastifyBaseLogger,
  ) {
    this.transport = createTransport(smtpUrl);
  }

  async send(message: MailMessage): Promise<void> {
    try {
      await this.transport.sendMail({ from: this.from, ...message });
    } catch (error) {
      this.log.error({ err: error, to: maskEmail(message.to) }, "Échec d'envoi d'email");
      throw error;
    }
  }
}

export function createMailer(env: Env, log: FastifyBaseLogger): Mailer {
  if (env.MAIL_TRANSPORT === 'smtp' && env.SMTP_URL !== undefined) {
    return new SmtpMailer(env.SMTP_URL, env.MAIL_FROM, log);
  }
  return new ConsoleMailer();
}

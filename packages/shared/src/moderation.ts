import { z } from 'zod';
import { roleSchema } from './auth.js';

/** Nombre de signalements ouverts (personnes distinctes) qui masque un graff automatiquement. */
export const AUTO_HIDE_THRESHOLD = 3;

export const REPORT_REASONS = ['HATE', 'SEXUAL', 'PERSONAL_DATA', 'SPAM', 'OTHER'] as const;
export const reportReasonSchema = z.enum(REPORT_REASONS);
export type ReportReason = z.infer<typeof reportReasonSchema>;

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  HATE: 'Haine ou harcèlement',
  SEXUAL: 'Contenu sexuel',
  PERSONAL_DATA: 'Données personnelles',
  SPAM: 'Publicité ou spam',
  OTHER: 'Autre raison',
};

export const reportBodySchema = z.object({
  reason: reportReasonSchema,
  comment: z.string().trim().max(500, '500 caractères au plus.').optional(),
});
export type ReportBody = z.infer<typeof reportBodySchema>;

export const reportResponseSchema = z.object({ reported: z.literal(true) });
export type ReportResponse = z.infer<typeof reportResponseSchema>;

/** Note obligatoire de toute décision de modération : elle est inscrite au journal. */
const noteSchema = z
  .string()
  .trim()
  .min(3, 'Explique ta décision en quelques mots.')
  .max(500, '500 caractères au plus.');

/** Un graff signalé, avec les signalements encore ouverts regroupés. */
export const moderationItemSchema = z.object({
  versionId: z.string(),
  wallCode: z.string(),
  floorIndex: z.number().int(),
  title: z.string().nullable(),
  author: z.object({ pseudo: z.string() }),
  publishedAt: z.iso.datetime(),
  hidden: z.boolean(),
  thumb: z.string(),
  medium: z.string(),
  reportCount: z.number().int().positive(),
  reasons: z.partialRecord(reportReasonSchema, z.number().int().positive()),
  comments: z.array(z.string()),
  firstReportedAt: z.iso.datetime(),
});
export type ModerationItem = z.infer<typeof moderationItemSchema>;

export const moderationQueueSchema = z.object({ items: z.array(moderationItemSchema) });
export type ModerationQueue = z.infer<typeof moderationQueueSchema>;

/** `hide` donne raison aux signalements, `restore` les rejette et rend le graff visible. */
export const moderationDecisionBodySchema = z.object({
  action: z.enum(['hide', 'restore']),
  note: noteSchema,
});
export type ModerationDecisionBody = z.infer<typeof moderationDecisionBodySchema>;

/** Durée en jours ; `null` pour une suspension définitive. */
export const banBodySchema = z.object({
  days: z.number().int().min(1).max(3650).nullable(),
  reason: noteSchema,
});
export type BanBody = z.infer<typeof banBodySchema>;

export const unbanBodySchema = z.object({ note: noteSchema });
export type UnbanBody = z.infer<typeof unbanBodySchema>;

export const roleChangeBodySchema = z.object({ role: roleSchema, note: noteSchema });
export type RoleChangeBody = z.infer<typeof roleChangeBodySchema>;

export const moderatedUserSchema = z.object({
  pseudo: z.string(),
  role: roleSchema,
  createdAt: z.iso.datetime(),
  bannedUntil: z.iso.datetime().nullable(),
  banReason: z.string().nullable(),
  publishedCount: z.number().int().nonnegative(),
  hiddenCount: z.number().int().nonnegative(),
});
export type ModeratedUser = z.infer<typeof moderatedUserSchema>;

export const moderatedUserListSchema = z.object({ users: z.array(moderatedUserSchema) });
export type ModeratedUserList = z.infer<typeof moderatedUserListSchema>;

export const auditEntrySchema = z.object({
  id: z.string(),
  actor: z.object({ pseudo: z.string() }).nullable(),
  action: z.string(),
  target: z.string(),
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.iso.datetime(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;

export const auditLogSchema = z.object({
  entries: z.array(auditEntrySchema),
  /** Curseur de la page suivante, `null` en fin de journal. */
  next: z.string().nullable(),
});
export type AuditLogPage = z.infer<typeof auditLogSchema>;

/** Date de fin d'une suspension définitive : au-delà de tout horizon raisonnable. */
export const PERMANENT_BAN_UNTIL = '9999-12-31T00:00:00.000Z';

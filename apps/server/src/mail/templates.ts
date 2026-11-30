import { APP_NAME } from '@opengraffiti/shared';
import type { MailMessage } from './mailer.js';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function layout(title: string, paragraphs: string[], link: string, cta: string): string {
  const body = paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
  return `<!doctype html><html lang="fr"><body style="background:#0e0e10;color:#e6e6e3;font-family:sans-serif;padding:24px">
<h1 style="color:#22e3f0">${escapeHtml(title)}</h1>${body}
<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#ff2bd6;color:#0e0e10;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${escapeHtml(cta)}</a></p>
<p style="color:#8d8d93;font-size:12px">Si le bouton ne marche pas, copie ce lien : ${escapeHtml(link)}</p>
</body></html>`;
}

export function verifyEmailMessage(to: string, pseudo: string, link: string): MailMessage {
  const lines = [
    `Salut ${pseudo},`,
    `Bienvenue dans le bâtiment ! Pour pouvoir peindre, confirme ton adresse email avec ce lien (valable 24 heures) :`,
  ];
  return {
    to,
    subject: `${APP_NAME} — confirme ton adresse email`,
    text: `${lines.join('\n\n')}\n\n${link}\n\nSi tu n'as pas créé de compte, ignore simplement cet email.`,
    html: layout(
      'Confirme ton adresse',
      [...lines, "Si tu n'as pas créé de compte, ignore cet email."],
      link,
      'Confirmer mon email',
    ),
  };
}

export function resetPasswordMessage(to: string, pseudo: string, link: string): MailMessage {
  const lines = [
    `Salut ${pseudo},`,
    'Tu as demandé à changer ton mot de passe. Ce lien est valable 1 heure et ne sert qu’une fois :',
  ];
  return {
    to,
    subject: `${APP_NAME} — nouveau mot de passe`,
    text: `${lines.join('\n\n')}\n\n${link}\n\nSi ce n'est pas toi, ignore cet email : ton mot de passe actuel reste valable.`,
    html: layout(
      'Nouveau mot de passe',
      [...lines, "Si ce n'est pas toi, ignore cet email."],
      link,
      'Choisir un mot de passe',
    ),
  };
}

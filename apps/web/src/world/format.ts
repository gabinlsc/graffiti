import type { FloorWall } from '@opengraffiti/shared';

/** « depuis 12 min », « depuis 3 h », « depuis 2 j ». */
export function formatSince(iso: string, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "depuis moins d'une minute";
  if (minutes < 60) return `depuis ${String(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `depuis ${String(hours)} h`;
  return `depuis ${String(Math.floor(hours / 24))} j`;
}

/** Texte de l'étiquette flottante d'un mur survolé. */
export function wallLabel(wall: FloorWall, now: Date): string {
  if (wall.status === 'in_progress') {
    const by = wall.lockedBy === null ? '' : ` par ${wall.lockedBy.pseudo}`;
    const since = wall.lockedSince === null ? '' : ` — ${formatSince(wall.lockedSince, now)}`;
    return `🔒 En cours${by}${since}`;
  }
  const version = wall.currentVersion;
  if (wall.status === 'published' && version !== null) {
    if (version.hidden) return 'Graff recouvert en attendant la modération';
    const title = version.title ?? 'Sans titre';
    return `${title} par ${version.author.pseudo} — ❤ ${String(version.likeCount)}`;
  }
  return 'Mur libre — Peindre';
}

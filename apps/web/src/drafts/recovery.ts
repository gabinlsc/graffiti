import type { Stroke } from '@opengraffiti/shared';

/** Longueur du début commun à deux listes de traits. */
export function commonPrefix(a: readonly Stroke[], b: readonly Stroke[]): number {
  const max = Math.min(a.length, b.length);
  for (let i = 0; i < max; i++) {
    if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return i;
  }
  return max;
}

export type Recovery =
  | { kind: 'none' }
  /** La version locale prolonge celle du serveur : on peut simplement ajouter les traits manquants. */
  | { kind: 'append'; extra: Stroke[] }
  /** Les deux versions ont divergé : on peut remplacer celle du serveur par la locale. */
  | { kind: 'replace'; strokes: Stroke[]; prefix: number };

/** Que faire des traits retrouvés sur l'appareil, au regard de ce que le serveur a enregistré ? */
export function compareWithServer(server: readonly Stroke[], local: readonly Stroke[]): Recovery {
  const prefix = commonPrefix(server, local);
  if (prefix === local.length) return { kind: 'none' };
  if (prefix === server.length) return { kind: 'append', extra: local.slice(prefix) };
  return { kind: 'replace', strokes: [...local], prefix };
}

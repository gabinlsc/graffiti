const NEONS = ['#ff2bd6', '#22e1ff', '#f5ff3b', '#7cff6b', '#ff8a3d', '#a98bff'];

/** Couleur stable par visiteur, tirée de son identifiant de présence. */
export function avatarColor(id: string): string {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return NEONS[hash % NEONS.length] ?? '#22e1ff';
}

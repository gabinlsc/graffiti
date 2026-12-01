const KEY = 'og.editSessionId';

/**
 * Identifiant d'édition propre à cet onglet : conservé au rechargement de la page,
 * différent dans chaque nouvel onglet (sessionStorage), pour distinguer les onglets.
 */
export function editSessionId(): string {
  try {
    const existing = window.sessionStorage.getItem(KEY);
    if (existing !== null) return existing;
    const created = crypto.randomUUID();
    window.sessionStorage.setItem(KEY, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

/** N'accepte qu'un chemin interne comme destination après connexion (pas de redirection ouverte). */
export function safeRedirect(value: string | null): string {
  return value !== null && value.startsWith('/') && !value.startsWith('//') ? value : '/';
}

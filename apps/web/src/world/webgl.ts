/** Le navigateur sait-il afficher la 3D ? (sinon : appareil trop ancien, WebGL désactivé…) */
export function hasWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return canvas.getContext('webgl2') !== null || canvas.getContext('webgl') !== null;
  } catch {
    return false;
  }
}

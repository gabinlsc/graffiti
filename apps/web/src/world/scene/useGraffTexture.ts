import { useEffect, useState } from 'react';
import { SRGBColorSpace, type Texture, TextureLoader } from 'three';

const loader = new TextureLoader();

/**
 * Charge la texture d'un graff et la libère dès qu'elle n'est plus affichée
 * (changement de niveau de détail, d'étage, démontage).
 */
export function useGraffTexture(url: string | null): Texture | null {
  // La texture est mémorisée avec son URL : une texture d'une autre URL n'est jamais renvoyée.
  const [state, setState] = useState<{ url: string; texture: Texture } | null>(null);

  useEffect(() => {
    if (url === null) return;
    let cancelled = false;
    let loaded: Texture | null = null;
    loader.load(
      url,
      (result) => {
        if (cancelled) {
          result.dispose();
          return;
        }
        result.colorSpace = SRGBColorSpace;
        result.anisotropy = 4;
        loaded = result;
        setState({ url, texture: result });
      },
      undefined,
      () => {
        // Image indisponible : le mur garde l'aspect de sa surface.
      },
    );
    return () => {
      cancelled = true;
      loaded?.dispose();
    };
  }, [url]);

  if (url === null || state === null) return null;
  // Pendant le chargement d'un autre niveau de détail, on garde l'image précédente.
  return state.texture;
}

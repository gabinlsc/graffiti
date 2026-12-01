import { useEffect, useState } from 'react';

/**
 * Vrai une fois la page chargée et le navigateur au repos : pour lancer un travail coûteux
 * (la 3D de l'accueil) sans retarder l'affichage du contenu.
 */
export function useIdle(maxWaitMs = 2000): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(
        () => {
          setIdle(true);
        },
        { timeout: maxWaitMs },
      );
      return () => {
        window.cancelIdleCallback(id);
      };
    }
    const timer = window.setTimeout(() => {
      setIdle(true);
    }, 300);
    return () => {
      window.clearTimeout(timer);
    };
  }, [maxWaitMs]);
  return idle;
}

/** Le visiteur a demandé à économiser ses données (navigateurs qui l'exposent). */
export function prefersSaveData(): boolean {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return connection?.saveData === true;
}

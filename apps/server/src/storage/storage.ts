import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { randomToken } from '../lib/crypto.js';

/**
 * Stockage des fichiers (traits, instantanés, images des graffs). L'interface permet de
 * passer plus tard à un stockage objet (S3…) sans toucher aux services.
 */
export interface StorageDriver {
  put(key: string, data: Uint8Array): Promise<void>;
  /** Contenu du fichier, ou null s'il n'existe pas. */
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
  /** Supprime toutes les clés commençant par ce préfixe (dossier). */
  deletePrefix(prefix: string): Promise<void>;
}

const KEY_PATTERN = /^[a-z0-9][a-z0-9/_.-]{0,250}$/i;

/** Refuse toute clé qui sortirait du dossier de stockage (« .. », chemin absolu…). */
export function assertSafeKey(key: string): void {
  if (
    !KEY_PATTERN.test(key) ||
    key.split('/').some((part) => part === '' || part === '.' || part === '..')
  ) {
    throw new Error(`Clé de stockage invalide : ${key}`);
  }
}

/** Stockage sur disque local, servi en partie par Nginx (`/media/`). */
export class LocalStorageDriver implements StorageDriver {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  private path(key: string): string {
    assertSafeKey(key);
    const full = resolve(join(this.root, key));
    if (!full.startsWith(this.root + sep)) throw new Error(`Clé de stockage invalide : ${key}`);
    return full;
  }

  /** Écriture atomique : fichier temporaire puis renommage, jamais de fichier à moitié écrit. */
  async put(key: string, data: Uint8Array): Promise<void> {
    const target = this.path(key);
    await mkdir(dirname(target), { recursive: true });
    const temporary = `${target}.${randomToken().slice(0, 12)}.tmp`;
    await writeFile(temporary, data);
    await rename(temporary, target);
  }

  async get(key: string): Promise<Uint8Array | null> {
    try {
      return new Uint8Array(await readFile(this.path(key)));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }

  async deletePrefix(prefix: string): Promise<void> {
    await rm(this.path(prefix.replace(/\/+$/, '')), { recursive: true, force: true });
  }
}

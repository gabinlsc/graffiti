import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LocalStorageDriver, assertSafeKey } from './storage.js';

describe('LocalStorageDriver', () => {
  it('écrit, relit et supprime des fichiers', async () => {
    const root = await mkdtemp(join(tmpdir(), 'og-storage-'));
    const storage = new LocalStorageDriver(root);
    await storage.put('drafts/abc/strokes.bin', new Uint8Array([1, 2, 3]));
    expect(await storage.get('drafts/abc/strokes.bin')).toEqual(new Uint8Array([1, 2, 3]));
    expect(await readdir(join(root, 'drafts/abc'))).toEqual(['strokes.bin']);
    await storage.put('drafts/abc/strokes.bin', new Uint8Array([4]));
    expect(await storage.get('drafts/abc/strokes.bin')).toEqual(new Uint8Array([4]));
    await storage.delete('drafts/abc/strokes.bin');
    expect(await storage.get('drafts/abc/strokes.bin')).toBeNull();
    await storage.put('drafts/abc/x.bin', new Uint8Array([1]));
    await storage.deletePrefix('drafts/abc/');
    expect(await storage.get('drafts/abc/x.bin')).toBeNull();
  });

  it('refuse les clés qui sortent du dossier de stockage', async () => {
    const storage = new LocalStorageDriver(await mkdtemp(join(tmpdir(), 'og-storage-')));
    for (const key of ['../secret', '/etc/passwd', 'a/../../b', 'a//b', '', 'a/./b']) {
      expect(() => {
        assertSafeKey(key);
      }, key).toThrow(/invalide/);
    }
    await expect(storage.get('../x')).rejects.toThrow(/invalide/);
  });
});

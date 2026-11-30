import { describe, expect, it } from 'vitest';
import { safeRedirect } from './redirect';

describe('safeRedirect', () => {
  it('garde les chemins internes', () => {
    expect(safeRedirect('/mur/B1-F07-Z03-W12')).toBe('/mur/B1-F07-Z03-W12');
  });

  it('refuse les redirections vers un autre site', () => {
    for (const value of [null, 'https://exemple.test', '//exemple.test', 'javascript:alert(1)']) {
      expect(safeRedirect(value)).toBe('/');
    }
  });
});

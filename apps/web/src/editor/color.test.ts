import { describe, expect, it } from 'vitest';
import { hsvToRgb, pushRecent, rgbToHsv } from './color';
import { ALL_COLORS, PALETTE } from './palette';

describe('palette', () => {
  it('propose 120 teintes nommées, uniques, en 12 familles', () => {
    expect(PALETTE).toHaveLength(12);
    expect(ALL_COLORS).toHaveLength(120);
    expect(new Set(ALL_COLORS.map((c) => c.name)).size).toBe(120);
    expect(ALL_COLORS.every((c) => /^#[0-9a-f]{6}$/.test(c.hex))).toBe(true);
  });
});

describe('couleurs', () => {
  it('convertit TSV ↔ RGB aller-retour', () => {
    for (const rgb of [
      [255, 43, 214],
      [34, 227, 240],
      [0, 0, 0],
      [128, 128, 128],
      [255, 212, 0],
      [20, 200, 60],
      [90, 10, 200],
    ] as [number, number, number][]) {
      expect(hsvToRgb(rgbToHsv(rgb))).toEqual(rgb);
    }
    expect(hsvToRgb({ h: 0, s: 1, v: 1 })).toEqual([255, 0, 0]);
    expect(hsvToRgb({ h: 360 + 120, s: 1, v: 1 })).toEqual([0, 255, 0]);
  });

  it('garde 12 couleurs récentes sans doublon', () => {
    let recent: string[] = [];
    for (let i = 0; i < 15; i++) recent = pushRecent(recent, `#00000${(i % 10).toString()}`);
    expect(recent).toHaveLength(10);
    recent = pushRecent(recent, '#FF2BD6');
    expect(recent[0]).toBe('#ff2bd6');
    const many = Array.from({ length: 20 }, (_, i) => `#${i.toString(16).padStart(6, '0')}`).reduce<
      string[]
    >((acc, hex) => pushRecent(acc, hex), []);
    expect(many).toHaveLength(12);
  });
});

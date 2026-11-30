import { describe, expect, it } from 'vitest';
import {
  BUILDING_CONFIG,
  ROOF_FLOOR_INDEX,
  WALL_CODE_PATTERN,
  canvasSizeFromMeters,
  floorCode,
  floorName,
} from './building.config.js';

describe('canvasSizeFromMeters', () => {
  it('convertit les mètres en pixels', () => {
    expect(canvasSizeFromMeters(1)).toBe(BUILDING_CONFIG.pxPerMeter);
    expect(canvasSizeFromMeters(2.5)).toBe(640);
  });

  it('plafonne à la résolution maximale', () => {
    expect(canvasSizeFromMeters(100)).toBe(BUILDING_CONFIG.maxCanvasPx);
  });

  it('garantit au moins un pixel', () => {
    expect(canvasSizeFromMeters(0.0001)).toBe(1);
  });

  it('refuse les dimensions invalides', () => {
    expect(() => canvasSizeFromMeters(0)).toThrow(RangeError);
    expect(() => canvasSizeFromMeters(-3)).toThrow(RangeError);
    expect(() => canvasSizeFromMeters(Number.NaN)).toThrow(RangeError);
  });
});

describe('floorCode / floorName', () => {
  it('code le sous-sol et les étages', () => {
    expect(floorCode(-1)).toBe('FS1');
    expect(floorCode(0)).toBe('F00');
    expect(floorCode(7)).toBe('F07');
    expect(floorCode(ROOF_FLOOR_INDEX)).toBe('F13');
    expect(() => floorCode(1.5)).toThrow(RangeError);
  });

  it('nomme les niveaux en français', () => {
    expect(floorName(-1)).toBe('Sous-sol');
    expect(floorName(0)).toBe('Rez-de-chaussée');
    expect(floorName(1)).toBe('1er étage');
    expect(floorName(7)).toBe('7e étage');
    expect(floorName(ROOF_FLOOR_INDEX)).toBe('Toit');
  });

  it('produit des codes de mur conformes au format', () => {
    expect(WALL_CODE_PATTERN.test(`B1-${floorCode(7)}-Z03-W12`)).toBe(true);
    expect(WALL_CODE_PATTERN.test(`B1-${floorCode(-1)}-Z03-W12`)).toBe(true);
    expect(WALL_CODE_PATTERN.test('B1-F7-Z03-W12')).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { BUILDING_CONFIG, canvasSizeFromMeters } from './building.config.js';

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

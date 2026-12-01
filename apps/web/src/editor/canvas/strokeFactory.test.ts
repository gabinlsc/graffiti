import { describe, expect, it } from 'vitest';
import { buildStroke, draftPoints, engineTool } from './strokeFactory';

const state = {
  tool: 'spray' as const,
  shapeKind: 'rect' as const,
  shapeStyle: 'marker' as const,
  stabilizer: 0,
  color: '#22e3f0',
  size: 10.3,
  opacity: 0.5,
  cap: 'fine' as const,
  tolerance: 10,
  stencilId: 'etoile',
  stencilSize: 100,
  activeSlot: 2,
};
const raw = [
  { x: 0, y: 0, p: 0.5, t: 0 },
  { x: 5, y: 9, p: 0.6, t: 10 },
  { x: 10, y: 0, p: 0.7, t: 20 },
];

describe('fabrique des traits', () => {
  it('associe les outils de l’interface à ceux du moteur', () => {
    expect(engineTool(state)).toBe('spray');
    expect(engineTool({ ...state, tool: 'shape' })).toBe('marker');
    expect(engineTool({ ...state, tool: 'eyedropper' })).toBeNull();
  });

  it('réduit une ligne droite à ses extrémités et une forme à son contour', () => {
    const draft = { tool: 'spray' as const, seed: 1, raw, straight: true, stencilCenter: null };
    expect(draftPoints(draft, state)).toEqual([raw[0], raw[2]]);
    expect(draftPoints({ ...draft, straight: false }, { ...state, tool: 'shape' })).toHaveLength(5);
    expect(draftPoints({ ...draft, straight: false }, state)).toEqual(raw);
    expect(draftPoints({ ...draft, raw: [] }, state)).toEqual([]);
    expect(draftPoints({ ...draft, straight: false }, { ...state, stabilizer: 8 }).length).toBe(
      raw.length + 1,
    );
  });

  it('construit un trait quantifié, avec le pochoir centré sur le premier appui', () => {
    const stroke = buildStroke(
      { tool: 'stencil', seed: 9, raw, straight: false, stencilCenter: { x: 50, y: 60 } },
      state,
    );
    expect(stroke).toMatchObject({
      tool: 'stencil',
      layer: 2,
      seed: 9,
      color: [34, 227, 240],
      size: 10.25,
      cap: 'fine',
    });
    expect(stroke.stencil).toEqual({ id: 'etoile', x: 0, y: 10, width: 100, height: 100 });
    expect(
      buildStroke({ tool: 'spray', seed: 9, raw, straight: false, stencilCenter: null }, state)
        .stencil,
    ).toBeNull();
  });
});

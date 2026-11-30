import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { anonymous, mockApi, renderAt } from '../test/render';

describe('BuildingPage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('explique l’absence de 3D quand WebGL est indisponible', async () => {
    // jsdom n'implémente pas WebGL : c'est exactement le cas d'un appareil sans 3D.
    mockApi({ 'GET /me': anonymous });
    renderAt('/batiment/etage/3');
    expect(await screen.findByRole('heading', { name: 'Vue 3D indisponible' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Retour à l’entrée' })).toBeInTheDocument();
  });
});

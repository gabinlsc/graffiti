import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '../app/queryClient';
import { HomePage } from './HomePage';

function renderPage() {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false } });
  return render(
    <QueryClientProvider client={client}>
      <HomePage />
    </QueryClientProvider>,
  );
}

describe('HomePage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('affiche la version quand le serveur répond', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          Response.json({ status: 'ok', version: '0.1.0', uptimeSeconds: 3, database: 'ok' }),
        ),
      ),
    );
    renderPage();
    expect(screen.getByRole('heading', { name: 'OpenGraffiti' })).toBeInTheDocument();
    expect(await screen.findByText(/version 0\.1\.0/)).toBeInTheDocument();
  });

  it('signale une maintenance quand la base est indisponible', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          Response.json({
            status: 'degraded',
            version: '0.1.0',
            uptimeSeconds: 3,
            database: 'unavailable',
          }),
        ),
      ),
    );
    renderPage();
    expect(await screen.findByText(/maintenance/)).toBeInTheDocument();
  });

  it('signale un serveur injoignable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('réseau'))),
    );
    renderPage();
    expect(await screen.findByText(/injoignable/)).toBeInTheDocument();
  });
});

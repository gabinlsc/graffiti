import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { HomePage } from '../pages/HomePage';
import { createQueryClient } from './queryClient';

export function App() {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <HomePage />
    </QueryClientProvider>
  );
}

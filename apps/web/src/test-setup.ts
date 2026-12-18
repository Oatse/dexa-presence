import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { queryClient } from './lib/api';

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

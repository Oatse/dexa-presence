import type { AuthResponse } from '@dexa/contracts';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError, meKey } from '../lib/api';

export function useSession() {
  return useQuery({
    queryKey: meKey,
    queryFn: async ({ signal }) => {
      try {
        return await api<AuthResponse>('/auth/me', { signal });
      } catch (error) {
        if (error instanceof ApiError && error.code === 'UNAUTHENTICATED')
          return null;
        throw error;
      }
    },
  });
}

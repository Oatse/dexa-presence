import type { BrowserContextOptions } from '@playwright/test';

export const deviceLocation = {
  permissions: ['geolocation'],
  geolocation: { latitude: -6.2, longitude: 106.8, accuracy: 20 },
} satisfies BrowserContextOptions;

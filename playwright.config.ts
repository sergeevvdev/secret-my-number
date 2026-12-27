import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/browser',
  use: {
    baseURL: 'http://localhost:3000',
    launchOptions: { executablePath: process.env.BROWSER_EXECUTABLE || undefined },
  },
  webServer: { command: 'pnpm dev', url: 'http://localhost:3000', reuseExistingServer: true },
});

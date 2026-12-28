import { defineConfig } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const target = process.env.TEST_BASE_URL;
const baseURL = target || 'http://127.0.0.1:3199';
export default defineConfig({
  testDir: 'tests/browser',
  workers: 1,
  timeout: 60000,
  use: { baseURL, launchOptions: { executablePath: process.env.BROWSER_EXECUTABLE || undefined } },
  webServer: target
    ? undefined
    : {
        command: 'npm run dev',
        url: baseURL + '/api/health',
        timeout: 60000,
        env: {
          PORT: '3199',
          DATABASE_URL: '',
          PUBLIC_ORIGIN: '',
          DATA_DIR: join(tmpdir(), 'smn-browser-' + process.pid),
        },
      },
});

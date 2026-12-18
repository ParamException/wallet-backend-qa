import { defineConfig } from '@playwright/test';
import path from 'node:path';

const port = Number(process.env.PORT ?? 3100);

// The app and the tests share one database file: the app writes it, the tests read it with SQL.
process.env.WALLET_DB ??= path.resolve('.data/wallet-test.db');
// Node's built-in SQLite prints an "experimental" warning in every process that loads it.
process.env.NODE_OPTIONS = [process.env.NODE_OPTIONS, '--disable-warning=ExperimentalWarning'].filter(Boolean).join(' ');

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // One retry on CI only, with a trace. Locally a failure fails, so flaky tests get noticed.
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'money', testDir: './tests/money' },
    { name: 'data-checks', testDir: './tests/data-checks' },
    { name: 'contract', testDir: './tests/contract' },
    // Runs last, once everything else has written to the database: the whole database must reconcile.
    { name: 'data-gate', testDir: './tests/data-gate', dependencies: ['money', 'data-checks', 'contract'] },
  ],
  webServer: {
    command: 'node app/start.mjs --reset --test-mode',
    url: `http://localhost:${port}/api/health`,
    env: { PORT: String(port), WALLET_DB: process.env.WALLET_DB },
    reuseExistingServer: !process.env.CI,
  },
});

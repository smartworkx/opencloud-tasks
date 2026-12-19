import { defineConfig } from '@playwright/test'

// Needs the local stack: `pnpm dev:up` (OpenCloud + Radicale) and a built extension: `pnpm build`.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: process.env.HEADED ? 180_000 : 30_000, // a slowed-down run needs more time per test
  workers: 1, // tests share one calendar, reset in globalSetup
  globalSetup: './tests/e2e/global-setup.ts',
  use: {
    headless: !process.env.HEADED,
    launchOptions: { slowMo: Number(process.env.SLOWMO ?? (process.env.HEADED ? 600 : 0)) },
    storageState: 'tests/e2e/.auth.json',
    baseURL: 'https://localhost:9200',
    ignoreHTTPSErrors: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure'
  }
})

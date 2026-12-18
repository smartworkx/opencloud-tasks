import { defineConfig } from '@playwright/test'

// Needs the local stack: `pnpm dev:up` (OpenCloud + Radicale) and a built extension: `pnpm build`.
export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1, // tests share one calendar, reset in globalSetup
  globalSetup: './tests/e2e/global-setup.ts',
  use: {
    headless: !process.env.HEADED,
    launchOptions: { slowMo: process.env.HEADED ? 600 : 0 },
    storageState: 'tests/e2e/.auth.json',
    baseURL: 'https://localhost:9200',
    ignoreHTTPSErrors: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure'
  }
})

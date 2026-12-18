import { chromium } from '@playwright/test'
// @ts-expect-error plain .mjs helper shared with `pnpm seed`
import { seed } from '../../scripts/seed.mjs'

export const AUTH = 'tests/e2e/.auth.json'

// Seeds the calendar and logs in once; every test reuses the session.
export default async function globalSetup() {
  await seed()
  const browser = await chromium.launch({ headless: !process.env.HEADED })
  const page = await browser.newPage({ baseURL: 'https://localhost:9200', ignoreHTTPSErrors: true })
  await page.goto('/')
  await page.locator('#oc-login-username').fill('admin')
  await page.locator('#oc-login-password').fill('admin')
  await page.getByRole('button', { name: 'Log in' }).click()
  await page.waitForURL(/localhost:9200\/(files|apps|tasks)/)
  await page.context().storageState({ path: AUTH })
  await browser.close()
}

import { devices, expect, test, type Page } from '@playwright/test'
// @ts-expect-error plain .mjs helper
import { seed } from '../../scripts/seed.mjs'

const openTasks = (page: Page) => page.goto('/tasks')

test.beforeEach(async () => {
  await seed()
})

test('shows seeded tasks with subtasks nested under their parent', async ({ page }) => {
  await openTasks(page)
  const items = page.locator('main li').filter({ has: page.locator('input[type=checkbox]') })
  await expect(items.first()).toContainText('Buy groceries')
  await expect(items.nth(1)).toContainText('Milk')
  await expect(items.nth(2)).toContainText('Bread')
  await expect(items.nth(3)).toContainText('Call the plumber')
  await page.screenshot({ path: 'test-results/tasks-list.png' })
})

test('adds a task and it survives a reload', async ({ page }) => {
  await openTasks(page)
  await page.getByPlaceholder('Add task').fill('Write e2e tests')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Write e2e tests')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Write e2e tests')).toBeVisible()
})

test('completing a task hides it and keeps it completed after reload', async ({ page }) => {
  await openTasks(page)
  await page.locator('li', { hasText: 'Call the plumber' }).locator('input[type=checkbox]').check()
  await expect(page.locator('main').getByText('Call the plumber')).toBeHidden()
  await page.reload()
  await expect(page.locator('main').getByText('Call the plumber')).toBeHidden()
})

// defaultBrowserType can't be set inside a describe group
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { defaultBrowserType: _unused, ...phone } = devices['Pixel 7']

const rowsOf = (page: Page) =>
  page.locator('main li').filter({ has: page.locator('input[type=checkbox]') })

test('dragging a task by its handle changes the order and keeps it after reload', async ({
  page
}) => {
  await openTasks(page)
  const rows = rowsOf(page)
  await expect(rows.nth(3)).toContainText('Call the plumber')
  await expect(rows.nth(4)).toContainText('Plan holiday')
  await rows
    .filter({ hasText: 'Plan holiday' })
    .locator('.drag-handle')
    .dragTo(rows.filter({ hasText: 'Call the plumber' }), { targetPosition: { x: 40, y: 2 } })
  await expect(rows.nth(3)).toContainText('Plan holiday')
  await page.reload()
  await expect(rows.nth(3)).toContainText('Plan holiday')
  await expect(rows.nth(4)).toContainText('Call the plumber')
})

test('dragging a project changes the project order and keeps it after reload', async ({ page }) => {
  await openTasks(page)
  const names = page.locator('nav li button')
  await expect(names.nth(0)).toContainText('Personal Calendar')
  await expect(names.nth(1)).toContainText('Errands')
  await page
    .locator('nav li', { hasText: 'Errands' })
    .locator('.drag-handle')
    .dragTo(page.locator('nav li', { hasText: 'Personal Calendar' }), {
      targetPosition: { x: 40, y: 2 }
    })
  await expect(names.nth(0)).toContainText('Errands')
  await page.reload()
  await expect(names.nth(0)).toContainText('Errands')
  await expect(names.nth(1)).toContainText('Personal Calendar')
})

test('a rejected save shows the error and does not leave the checkbox ticked', async ({ page }) => {
  await openTasks(page)
  await page.route('**/caldav/**', (route) =>
    route.request().method() === 'PUT' ? route.fulfill({ status: 401 }) : route.continue()
  )
  const row = rowsOf(page).filter({ hasText: 'Call the plumber' })
  await row.locator('input[type=checkbox]').click()
  await expect(page.locator('main')).toContainText('401')
  await expect(row.locator('input[type=checkbox]')).not.toBeChecked()
})

test('a 401 on save renews the login and retries, so the task is still saved', async ({ page }) => {
  await openTasks(page)
  let rejected = 0
  await page.route('**/caldav/**', (route) => {
    if (route.request().method() === 'PUT' && rejected++ === 0)
      return route.fulfill({ status: 401 })
    return route.continue()
  })
  const row = rowsOf(page).filter({ hasText: 'Call the plumber' })
  await row.locator('input[type=checkbox]').click()
  await expect(row).toHaveCount(0)
  await page.reload()
  await expect(rowsOf(page).filter({ hasText: 'Call the plumber' })).toHaveCount(0)
  expect(rejected).toBeGreaterThan(1)
})

test('undo in the toast brings a completed task back', async ({ page }) => {
  await openTasks(page)
  const row = rowsOf(page).filter({ hasText: 'Call the plumber' })
  await row.locator('input[type=checkbox]').click()
  await expect(row).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(row).toHaveCount(1)
  await expect(row.locator('input[type=checkbox]')).not.toBeChecked()
  await page.reload()
  await expect(rowsOf(page).filter({ hasText: 'Call the plumber' })).toHaveCount(1)
})

test('show completed lists finished tasks and a tick reopens them', async ({ page }) => {
  await openTasks(page)
  await rowsOf(page).filter({ hasText: 'Call the plumber' }).locator('input[type=checkbox]').click()
  await expect(rowsOf(page).filter({ hasText: 'Call the plumber' })).toHaveCount(0)
  await page.getByLabel('Show completed').check()
  const row = rowsOf(page).filter({ hasText: 'Call the plumber' })
  await expect(row.locator('input[type=checkbox]')).toBeChecked()
  await row.locator('input[type=checkbox]').click()
  await expect(row.locator('input[type=checkbox]')).not.toBeChecked()
  await page.getByLabel('Show completed').uncheck()
  await expect(row).toHaveCount(1)
})

test('closing a project hides it, show closed lists it, reopening brings it back', async ({
  page
}) => {
  await openTasks(page)
  const names = page.locator('nav li button')
  await page.locator('nav li button', { hasText: 'Errands' }).click()
  await page.getByRole('button', { name: 'Close project' }).click()
  await expect(names.filter({ hasText: 'Errands' })).toHaveCount(0)
  await page.reload()
  await expect(names.filter({ hasText: 'Errands' })).toHaveCount(0)
  await page.getByLabel('Show closed projects').check()
  await names.filter({ hasText: 'Errands' }).click()
  await page.getByRole('button', { name: 'Reopen project' }).click()
  await page.getByLabel('Show closed projects').uncheck()
  await expect(names.filter({ hasText: 'Errands' })).toHaveCount(1)
})

test.describe('on a phone', () => {
  test.use(phone)

  test('dragging with a finger reorders tasks', async ({ page }) => {
    await openTasks(page)
    const rows = rowsOf(page)
    await expect(rows.nth(4)).toContainText('Plan holiday')
    const from = (await rows.nth(4).locator('.drag-handle').boundingBox())!
    const to = (await rows.nth(3).boundingBox())!
    const cdp = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y }]
      })
    const x = from.x + from.width / 2
    const y0 = from.y + from.height / 2
    await touch('touchStart', x, y0)
    for (let i = 1; i <= 8; i++) await touch('touchMove', x, y0 + ((to.y + 2 - y0) * i) / 8)
    await touch('touchEnd', x, to.y + 2)
    await expect(rows.nth(3)).toContainText('Plan holiday')
    await page.reload()
    await expect(rows.nth(3)).toContainText('Plan holiday')
  })
})

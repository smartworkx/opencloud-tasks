import { expect, test, type Page } from '@playwright/test'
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
  await expect(page.getByText('Call the plumber')).toBeHidden()
  await page.reload()
  await expect(page.getByText('Call the plumber')).toBeHidden()
})

test('dragging a task above another changes the order and keeps it after reload', async ({
  page
}) => {
  await openTasks(page)
  const rows = page.locator('main li').filter({ has: page.locator('input[type=checkbox]') })
  await expect(rows.nth(3)).toContainText('Call the plumber')
  await expect(rows.nth(4)).toContainText('Plan holiday')
  await rows
    .filter({ hasText: 'Plan holiday' })
    .dragTo(rows.filter({ hasText: 'Call the plumber' }), {
      targetPosition: { x: 20, y: 2 }
    })
  await expect(rows.nth(3)).toContainText('Plan holiday')
  await page.reload()
  await expect(rows.nth(3)).toContainText('Plan holiday')
  await expect(rows.nth(4)).toContainText('Call the plumber')
})

import { devices, expect, test, type Page } from '@playwright/test'
// @ts-expect-error plain .mjs helper
import { seed } from '../../scripts/seed.mjs'

// wait for the first project to load, otherwise typing happens before the page can use it
const openTasks = async (page: Page) => {
  await page.goto('/tasks')
  await expect(page.getByText('Buy groceries')).toBeVisible()
}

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
  const names = page.locator('nav li [data-project]')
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
  const names = page.locator('nav li [data-project]')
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

test('sets, changes and clears a due date, kept after reload', async ({ page }) => {
  await openTasks(page)
  const row = () => rowsOf(page).filter({ hasText: 'Call the plumber' })
  await row().getByRole('button', { name: 'Set date' }).click()
  await row().getByLabel('Due date').fill('2027-05-01')
  // the time input and the Clear button only render once the saved task has a due date
  await expect(row().getByRole('button', { name: 'Clear date' })).toBeVisible()
  await expect(row().getByLabel('Due date')).toHaveValue('2027-05-01')
  await row().getByLabel('Due time').fill('09:30')
  await row().getByRole('button', { name: 'Done' }).click()
  await expect(row()).toContainText('2027-05-01 09:30')
  await page.reload()
  await expect(row()).toContainText('2027-05-01 09:30')
  await row().getByRole('button', { name: '2027-05-01 09:30' }).click()
  await row().getByRole('button', { name: 'Clear date' }).click()
  await row().getByRole('button', { name: 'Done' }).click()
  await expect(row()).not.toContainText('2027')
  await page.reload()
  await expect(row()).not.toContainText('2027')
})

test('edits title, notes and priority, kept after reload', async ({ page }) => {
  await openTasks(page)
  await rowsOf(page)
    .filter({ hasText: 'Call the plumber' })
    .getByRole('button', { name: 'Edit' })
    .click()
  await page.getByLabel('Title').fill('Call the electrician')
  await page.getByLabel('Notes').fill('about the fuse box')
  await page.getByLabel('Priority').selectOption('1')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const row = rowsOf(page).filter({ hasText: 'Call the electrician' })
  await expect(row).toBeVisible()
  await page.reload()
  await rowsOf(page)
    .filter({ hasText: 'Call the electrician' })
    .getByRole('button', { name: 'Edit' })
    .click()
  await expect(page.getByLabel('Notes')).toHaveValue('about the fuse box')
  await expect(page.getByLabel('Priority')).toHaveValue('1')
})

test('View shows and hides the notes of a task, in the list and on the board', async ({ page }) => {
  await openTasks(page)
  const row = rowsOf(page).filter({ hasText: 'Call the plumber' })
  await row.getByRole('button', { name: 'View' }).click()
  await expect(row).toContainText('No notes')
  await row.getByRole('button', { name: 'Edit' }).click()
  await page.getByLabel('Notes').fill('about the leaking tap')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(row.locator('[data-notes]')).toHaveText('about the leaking tap')
  await row.getByRole('button', { name: 'View' }).click()
  await expect(row).not.toContainText('about the leaking tap')
  await page.getByRole('button', { name: 'Board', exact: true }).click()
  await row.getByRole('button', { name: 'View' }).click()
  await expect(row.locator('[data-notes]')).toHaveText('about the leaking tap')
})

test('a project shows its goal under the title, other projects do not', async ({ page }) => {
  await openTasks(page)
  const goal = page.locator('[data-goal]')
  await expect(goal).toHaveCount(0)
  await rowsOf(page)
    .filter({ hasText: 'Plan holiday' })
    .getByRole('button', { name: 'Edit' })
    .click()
  await page.getByLabel('Labels').fill('goal')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(goal).toHaveText('Plan holiday')
  await page.locator('nav li button', { hasText: 'Errands' }).click()
  await expect(page.getByText('Pay rent')).toBeVisible()
  await expect(goal).toHaveCount(0)
  await page.locator('nav li button', { hasText: 'Personal Calendar' }).click()
  await expect(goal).toHaveText('Plan holiday')
})

test('deleting a task removes it for good', async ({ page }) => {
  await openTasks(page)
  const row = () => rowsOf(page).filter({ hasText: 'Call the plumber' })
  await row().getByRole('button', { name: 'Edit' }).click()
  await page.getByRole('button', { name: 'Delete' }).click()
  await expect(row()).toHaveCount(0)
  await page.reload()
  await expect(row()).toHaveCount(0)
})

test('undo in the toast brings a deleted task back, also after reload', async ({ page }) => {
  await openTasks(page)
  const row = () => rowsOf(page).filter({ hasText: 'Call the plumber' })
  await row().getByRole('button', { name: 'Edit' }).click()
  await page.getByRole('button', { name: 'Delete' }).click()
  await expect(row()).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(row()).toHaveCount(1)
  await page.reload()
  await expect(row()).toHaveCount(1)
})

const row = (page: Page, text: string) => rowsOf(page).filter({ hasText: text })
const edit = (page: Page, text: string) =>
  row(page, text).getByRole('button', { name: 'Edit' }).click()

test('adds a subtask under a task, kept after reload', async ({ page }) => {
  await openTasks(page)
  await edit(page, 'Call the plumber')
  await page.getByLabel('New subtask').fill('Ask for a quote')
  await page.getByRole('button', { name: 'Add subtask' }).click()
  await expect(row(page, 'Ask for a quote')).not.toHaveCSS('padding-left', '0px')
  await page.reload()
  await expect(rowsOf(page).nth(4)).toContainText('Ask for a quote')
  await expect(row(page, 'Ask for a quote')).not.toHaveCSS('padding-left', '0px')
})

test('moves a task under another parent and back to the top', async ({ page }) => {
  await openTasks(page)
  await edit(page, 'Plan holiday')
  await page.getByLabel('Parent').selectOption({ label: 'Call the plumber' })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(row(page, 'Plan holiday')).not.toHaveCSS('padding-left', '0px')
  await page.reload()
  await expect(row(page, 'Plan holiday')).not.toHaveCSS('padding-left', '0px')
  await edit(page, 'Plan holiday')
  await page.getByLabel('Parent').selectOption({ label: 'No parent' })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(row(page, 'Plan holiday')).toHaveCSS('padding-left', '0px')
})

test('moves a task to another project', async ({ page }) => {
  await openTasks(page)
  await edit(page, 'Call the plumber')
  await page.getByLabel(/^Project/).selectOption({ label: 'Errands' })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(row(page, 'Call the plumber')).toHaveCount(0)
  await page.locator('nav').getByRole('button', { name: 'Errands', exact: true }).click()
  await expect(row(page, 'Call the plumber')).toHaveCount(1)
  await page.reload()
  await page.locator('nav').getByRole('button', { name: 'Errands', exact: true }).click()
  await expect(row(page, 'Call the plumber')).toHaveCount(1)
})

test('converts a task to a project, with its subtasks', async ({ page }) => {
  await openTasks(page)
  await rowsOf(page)
    .filter({ hasText: 'Buy groceries' })
    .getByRole('button', { name: 'Edit' })
    .click()
  await page.getByRole('button', { name: 'Convert to project' }).click()
  await expect(page.getByRole('heading', { name: 'Buy groceries', exact: true })).toBeVisible()
  await expect(rowsOf(page)).toHaveCount(3)
  await expect(rowsOf(page).filter({ hasText: 'Milk' })).toHaveCount(1)
  await page.locator('nav li [data-project]', { hasText: 'Personal Calendar' }).click()
  await expect(rowsOf(page).filter({ hasText: 'Call the plumber' })).toHaveCount(1)
  await expect(rowsOf(page)).toHaveCount(2)
})

test('labels show on the row and can be searched', async ({ page }) => {
  await openTasks(page)
  await edit(page, 'Call the plumber')
  await page.getByLabel('Labels').fill('home, urgent')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(row(page, 'Call the plumber')).toContainText('#urgent')
  await page.getByPlaceholder('Search tasks').fill('urgent')
  await expect(rowsOf(page)).toHaveCount(1)
  await expect(row(page, 'Call the plumber')).toBeVisible()
})

test('completing a repeating task moves its date and keeps it open', async ({ page }) => {
  await openTasks(page)
  await page.locator('nav').getByRole('button', { name: 'Errands', exact: true }).click()
  await row(page, 'Pay rent').locator('input[type=checkbox]').check()
  await expect(row(page, 'Pay rent')).toContainText('2099-02-15')
  await expect(row(page, 'Pay rent').locator('input[type=checkbox]')).not.toBeChecked()
  await page.reload()
  await page.locator('nav').getByRole('button', { name: 'Errands', exact: true }).click()
  await expect(row(page, 'Pay rent')).toContainText('2099-02-15')
})

test('sets a repeat in the editor, kept after reload and used when completing', async ({
  page
}) => {
  await openTasks(page)
  await navButton(page, 'Errands').click()
  await edit(page, 'Pay rent')
  const repeat = page.getByLabel('Repeat')
  await expect(repeat).toHaveValue('FREQ=MONTHLY')
  await repeat.selectOption('Weekly')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(repeat).toHaveCount(0)
  await page.reload()
  await navButton(page, 'Errands').click()
  await row(page, 'Pay rent').locator('input[type=checkbox]').check()
  await expect(row(page, 'Pay rent')).toContainText('2099-01-22')
  await edit(page, 'Pay rent')
  await repeat.selectOption('Never')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await row(page, 'Pay rent').locator('input[type=checkbox]').check()
  await expect(row(page, 'Pay rent').locator('input[type=checkbox]')).toBeChecked()
})

test('a quarterly repeat chosen in the editor is kept after reload', async ({ page }) => {
  await openTasks(page)
  await navButton(page, 'Errands').click()
  await edit(page, 'Pay rent')
  const repeat = page.getByLabel('Repeat')
  await repeat.selectOption('Quarterly')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(repeat).toHaveCount(0)
  await page.reload()
  await navButton(page, 'Errands').click()
  await edit(page, 'Pay rent')
  await expect(repeat).toHaveValue('FREQ=MONTHLY;INTERVAL=3')
  await expect(repeat.locator('option:checked')).toHaveText('Quarterly')
})

test('Today lists overdue tasks and Upcoming later ones, across projects', async ({ page }) => {
  await openTasks(page)
  await page.locator('nav').getByRole('button', { name: 'Today' }).click()
  await expect(row(page, 'Renew passport')).toBeVisible()
  await expect(row(page, 'Book far future trip')).toHaveCount(0)
  await page.locator('nav').getByRole('button', { name: 'Upcoming' }).click()
  await expect(row(page, 'Book far future trip')).toBeVisible()
  await expect(row(page, 'Renew passport')).toHaveCount(0)
})

test('search finds tasks in every project', async ({ page }) => {
  await openTasks(page)
  await page.getByPlaceholder('Search tasks').fill('passport')
  await expect(rowsOf(page)).toHaveCount(1)
  await expect(row(page, 'Renew passport')).toBeVisible()
})

const navButton = (page: Page, name: string) =>
  page.locator('nav').getByRole('button', { name, exact: true })
const localDay = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

test('a saved filter combines conditions across projects and survives a reload', async ({
  page
}) => {
  await openTasks(page)
  await page.getByPlaceholder('Filter name').fill('Urgent or late')
  await page.getByPlaceholder('Filter query').fill('p1 | overdue')
  await page.getByRole('button', { name: 'Add filter' }).click()
  await navButton(page, 'Urgent or late').click()
  await expect(row(page, 'Buy groceries')).toBeVisible()
  await expect(row(page, 'Renew passport')).toBeVisible()
  await expect(row(page, 'Call the plumber')).toHaveCount(0)
  await page.reload()
  await expect(navButton(page, 'Urgent or late')).toBeVisible()
  await page.getByRole('button', { name: 'Delete filter Urgent or late' }).click()
  await expect(navButton(page, 'Urgent or late')).toHaveCount(0)
})

test('a filter that does not parse is refused', async ({ page }) => {
  await openTasks(page)
  await page.getByPlaceholder('Filter name').fill('Bad')
  await page.getByPlaceholder('Filter query').fill('nonsense &')
  await page.getByRole('button', { name: 'Add filter' }).click()
  await expect(page.getByText('Invalid filter query')).toBeVisible()
  await expect(navButton(page, 'Bad')).toHaveCount(0)
})

test('board layout groups tasks by label and is remembered', async ({ page }) => {
  await openTasks(page)
  await edit(page, 'Call the plumber')
  await page.getByLabel('Labels').fill('work')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: 'Board', exact: true }).click()
  await expect(page.locator('h3', { hasText: 'No section' })).toBeVisible()
  await expect(page.locator('h3', { hasText: 'work' }).locator('..')).toContainText(
    'Call the plumber'
  )
  await page.reload()
  await expect(page.locator('h3', { hasText: 'work' })).toBeVisible()
})

test('calendar layout shows a task on its due date', async ({ page }) => {
  await openTasks(page)
  await row(page, 'Call the plumber').getByRole('button', { name: 'Set date' }).click()
  await row(page, 'Call the plumber').getByLabel('Due date').fill(localDay())
  await expect(
    row(page, 'Call the plumber').getByRole('button', { name: 'Clear date' })
  ).toBeVisible()
  await page.getByRole('button', { name: 'Calendar', exact: true }).click()
  await expect(page.locator(`[data-date="${localDay()}"]`)).toContainText('Call the plumber')
})

test('the plus next to a project adds a task to that project', async ({ page }) => {
  await openTasks(page)
  await page.getByRole('button', { name: 'Add task to Errands' }).click()
  await expect(page.getByPlaceholder('Add task')).toBeFocused()
  await page.keyboard.type('Return the parcel')
  await page.keyboard.press('Enter')
  await expect(rowsOf(page).filter({ hasText: 'Return the parcel' })).toHaveCount(1)
  await expect(rowsOf(page).filter({ hasText: 'Pay rent' })).toHaveCount(1)
  await page.locator('nav li [data-project]', { hasText: 'Personal Calendar' }).click()
  await expect(rowsOf(page).filter({ hasText: 'Buy groceries' })).toHaveCount(1)
  await expect(rowsOf(page).filter({ hasText: 'Return the parcel' })).toHaveCount(0)
})

test('edits the name and the goal of a project, kept after reload', async ({ page }) => {
  await openTasks(page)
  // a project of its own: the seed resets tasks, not the names of the seeded projects
  await page.getByPlaceholder('New project').fill('Garden')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Garden', exact: true })).toBeVisible()
  const save = async (name: string, goal: string) => {
    await page.getByRole('button', { name: 'Edit project' }).click()
    const form = page.locator('[data-project-form]')
    await form.getByLabel('Project name').fill(name)
    await form.getByLabel('Goal').fill(goal)
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toHaveCount(0)
  }
  await save('Garden & shed', 'Done when: the shed is painted')
  await expect(page.locator('[data-goal]')).toHaveText('Done when: the shed is painted')
  await save('Garden & shed', 'Done when: the shed is green')
  await page.reload()
  await page.locator('nav li [data-project]', { hasText: 'Garden & shed' }).click()
  await expect(page.getByRole('heading', { name: 'Garden & shed', exact: true })).toBeVisible()
  await expect(page.locator('[data-goal]')).toHaveText('Done when: the shed is green')
  await expect(rowsOf(page)).toHaveCount(1) // the goal was changed, not added again
})

test('a click on a task shows its notes until Esc, a double click opens the editor', async ({
  page
}) => {
  await openTasks(page)
  const task = row(page, 'Call the plumber')
  await task.getByText('Call the plumber').click()
  await expect(task).toContainText('No notes')
  await page.keyboard.press('Escape')
  await expect(task).not.toContainText('No notes')
  await task.getByText('Call the plumber').dblclick()
  await expect(page.getByLabel('Title')).toHaveValue('Call the plumber')
  await expect(page.locator('[data-notes]')).toHaveCount(0)
  await expect(page.getByLabel('Title')).toBeFocused()
  await page.keyboard.type('Call the electrician')
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Title')).toHaveCount(0)
  await page.reload()
  await expect(row(page, 'Call the electrician')).toBeVisible()
})

test('dragging a task onto a project moves it there with its subtasks', async ({ page }) => {
  await openTasks(page)
  await row(page, 'Buy groceries')
    .locator('.drag-handle')
    .dragTo(page.locator('nav li', { hasText: 'Errands' }))
  await expect(row(page, 'Buy groceries')).toHaveCount(0)
  await expect(row(page, 'Milk')).toHaveCount(0)
  await page.locator('nav').getByRole('button', { name: 'Errands', exact: true }).click()
  await expect(row(page, 'Buy groceries')).toHaveCount(1)
  await expect(row(page, 'Milk')).not.toHaveCSS('padding-left', '0px')
})

test('collapses subtasks, also after reload, and opens them again', async ({ page }) => {
  await openTasks(page)
  const arrow = row(page, 'Buy groceries').getByRole('button', { name: 'Subtasks', exact: true })
  await arrow.click()
  await expect(row(page, 'Milk')).toHaveCount(0)
  await expect(row(page, 'Call the plumber')).toHaveCount(1)
  await page.reload()
  await expect(row(page, 'Buy groceries')).toHaveCount(1)
  await expect(row(page, 'Milk')).toHaveCount(0)
  // editing a hidden subtask from the board shows it again
  await page.getByRole('button', { name: 'Board', exact: true }).click()
  await page.getByText('Milk', { exact: true }).dblclick()
  await expect(page.getByLabel('Title')).toHaveValue('Milk')
  await page.keyboard.press('Escape')
  await arrow.click()
  await arrow.click()
  await expect(row(page, 'Milk')).toHaveCount(1)
})

test('converts a project to one task in another project, and back', async ({ page }) => {
  await openTasks(page)
  await page.getByPlaceholder('New project').fill('Garden')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Garden', exact: true })).toBeVisible()
  await page.getByPlaceholder('Add task').fill('Buy seeds')
  await page.keyboard.press('Enter')
  await expect(row(page, 'Buy seeds')).toBeVisible()
  await row(page, 'Buy seeds').getByRole('button', { name: 'Edit' }).click()
  await page.getByLabel('Labels').fill('goal')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('[data-goal]')).toHaveText('Buy seeds')
  await page.getByRole('button', { name: 'Convert to task' }).click()
  const target = page.getByLabel('Make this project one task in')
  await expect(target.getByRole('option', { name: 'Garden' })).toHaveCount(0)
  await target.selectOption('Errands')
  await page.getByRole('button', { name: 'Convert', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Errands', exact: true })).toBeVisible()
  await expect(navButton(page, 'Garden')).toHaveCount(0)
  await page.reload()
  await navButton(page, 'Errands').click()
  await expect(rowsOf(page)).toHaveCount(5) // three of its own
  await expect(page.locator('[data-goal]')).toHaveCount(0) // it is not the goal of this project
  await rowsOf(page)
    .filter({ hasText: 'Garden' })
    .getByRole('button', { name: 'Edit' })
    .first()
    .click()
  await page.getByRole('button', { name: 'Convert to project' }).click()
  await expect(page.getByRole('heading', { name: 'Garden', exact: true })).toBeVisible()
  await expect(rowsOf(page)).toHaveCount(2)
  await expect(row(page, 'Buy seeds')).toBeVisible()
  await expect(page.locator('[data-goal]')).toHaveText('Buy seeds')
})

test('creates a project', async ({ page }) => {
  await openTasks(page)
  await page.getByPlaceholder('New project').fill('Garden')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Garden', exact: true })).toBeVisible()
  await page.reload()
  await expect(
    page.locator('nav li').getByRole('button', { name: 'Garden', exact: true })
  ).toBeVisible()
})

test('saves a project as a template and creates a project from it', async ({ page }) => {
  await openTasks(page)
  await navButton(page, 'Errands').click()
  await page.getByPlaceholder('Template name').fill('Chores')
  await page.getByRole('button', { name: 'Save project as template' }).click()
  await page
    .locator('[data-templates]')
    .getByRole('button', { name: 'Chores', exact: true })
    .click()
  await expect(page.getByRole('heading', { name: 'Chores', exact: true })).toBeVisible()
  await expect(row(page, 'Pay rent')).toBeVisible()
  await expect(row(page, 'Pay rent')).not.toContainText('2099')
  await page.reload()
  await expect(
    page.locator('nav li').getByRole('button', { name: 'Chores', exact: true })
  ).toBeVisible()
})

test('filters and templates follow you to another device, the layout does not', async ({
  page,
  browser
}) => {
  await openTasks(page)
  await page.getByPlaceholder('Filter name').fill('Synced one')
  await page.getByPlaceholder('Filter query').fill('p1')
  await page.getByRole('button', { name: 'Add filter' }).click()
  await navButton(page, 'Errands').click()
  await page.getByPlaceholder('Template name').fill('Shared')
  await page.getByRole('button', { name: 'Save project as template' }).click()
  await expect(
    page.locator('[data-templates]').getByRole('button', { name: 'Shared', exact: true })
  ).toBeVisible()
  await page.getByRole('button', { name: 'Board', exact: true }).click()
  await expect(page.locator('h3').first()).toBeVisible()

  // a second browser profile: no local storage, same login
  const other = await browser.newContext({
    storageState: 'tests/e2e/.auth.json',
    baseURL: 'https://localhost:9200',
    ignoreHTTPSErrors: true
  })
  const page2 = await other.newPage()
  await openTasks(page2)
  await expect(navButton(page2, 'Synced one')).toBeVisible()
  await expect(
    page2.locator('[data-templates]').getByRole('button', { name: 'Shared', exact: true })
  ).toBeVisible()
  await expect(page2.locator('h3')).toHaveCount(0)
  await other.close()
})

test('a reminder is optional, can be set to a moment, kept after reload and cleared again', async ({
  page
}) => {
  await openTasks(page)
  await edit(page, 'Call the plumber')
  await expect(page.getByLabel('Reminder', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Clear reminder' })).toHaveCount(0)
  // saving without touching the reminder must not invent one
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Add reminder' })).toBeHidden()
  await edit(page, 'Call the plumber')
  await expect(page.getByLabel('Reminder', { exact: true })).toHaveCount(0)

  // adding one starts at the current time
  await page.getByRole('button', { name: 'Add reminder' }).click()
  // Firefox on Android has no time picker in a datetime-local field, so date and time are separate
  await expect(page.locator('input[type=datetime-local]')).toHaveCount(0)
  const time = page.getByLabel('Reminder time')
  const value = `${await page.getByLabel('Reminder', { exact: true }).inputValue()}T${await time.inputValue()}`
  const off = await page.evaluate((v) => Math.abs(new Date(v).getTime() - Date.now()), value)
  expect(off).toBeLessThan(2 * 60_000)

  await page.getByLabel('Reminder', { exact: true }).fill('2027-02-28')
  await time.fill('09:30')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByLabel('Reminder', { exact: true })).toBeHidden() // saved
  await page.reload()
  await expect(row(page, 'Call the plumber')).toBeVisible()
  await expect(row(page, 'Call the plumber')).toContainText('⏰ 2027-02-28 09:30')
  await expect(row(page, 'Buy groceries')).not.toContainText('⏰')
  await edit(page, 'Call the plumber')
  await expect(page.getByLabel('Reminder', { exact: true })).toHaveValue('2027-02-28')
  await expect(time).toHaveValue('09:30')

  await page.getByRole('button', { name: 'Clear reminder' }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeHidden() // saved
  await page.reload()
  await edit(page, 'Call the plumber')
  await expect(page.getByLabel('Reminder', { exact: true })).toHaveCount(0)
})

const selected = (page: Page) => page.locator('main li[data-selected="true"]')

test('keyboard: j and k move the selection, gg and G jump, x completes', async ({ page }) => {
  await openTasks(page)
  await page.keyboard.press('j')
  await expect(selected(page)).toContainText('Buy groceries')
  await page.keyboard.press('j')
  await expect(selected(page)).toContainText('Milk')
  await page.keyboard.press('k')
  await expect(selected(page)).toContainText('Buy groceries')
  await page.keyboard.press('G')
  await expect(selected(page)).toContainText('Plan holiday')
  await page.keyboard.press('g')
  await page.keyboard.press('g')
  await expect(selected(page)).toContainText('Buy groceries')

  for (let i = 0; i < 3; i++) await page.keyboard.press('j')
  await expect(selected(page)).toContainText('Call the plumber')
  await page.keyboard.press('x')
  await expect(page.locator('main').getByText('Call the plumber')).toBeHidden()
})

test('keyboard: e edits the selected task, Ctrl+Enter saves, Esc cancels', async ({ page }) => {
  await openTasks(page)
  await page.keyboard.press('G')
  await page.keyboard.press('e')
  await expect(page.getByLabel('Title')).toBeFocused()
  await page.keyboard.type('Plan the holiday')
  await page.keyboard.press('Control+Enter')
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeHidden()
  await expect(row(page, 'Plan the holiday')).toBeVisible()

  await page.keyboard.press('e')
  await expect(page.getByLabel('Title')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByLabel('Title')).toBeHidden()
})

test('keyboard: dd deletes the selected task and the toast undoes it', async ({ page }) => {
  await openTasks(page)
  await page.keyboard.press('G')
  await page.keyboard.press('d')
  await page.keyboard.press('d')
  await expect(page.locator('main').getByText('Plan holiday')).toBeHidden()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(row(page, 'Plan holiday')).toBeVisible()
})

test('keyboard: o adds a task, / searches, gt and gu switch view, typing is left alone', async ({
  page
}) => {
  await openTasks(page)
  await page.keyboard.press('o')
  await expect(page.getByPlaceholder('Add task')).toBeFocused()
  await page.keyboard.type('jjxx via keys')
  await page.keyboard.press('Enter')
  await expect(row(page, 'jjxx via keys')).toBeVisible()
  await expect(selected(page)).toHaveCount(0) // the letters went into the field

  await page.keyboard.press('Escape') // leaves the field, as in vim
  await page.keyboard.press('/')
  await expect(page.getByPlaceholder('Search tasks')).toBeFocused()
  await page.keyboard.press('Escape')
  await page.locator('main h1').click()
  await page.keyboard.press('g')
  await page.keyboard.press('t')
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  await page.keyboard.press('g')
  await page.keyboard.press('u')
  await expect(page.getByRole('heading', { name: 'Upcoming' })).toBeVisible()
})

test('keyboard: r and a open the editor on the reminder and the subtask field', async ({
  page
}) => {
  await openTasks(page)
  await page.keyboard.press('G')
  await page.keyboard.press('r')
  await expect(page.getByLabel('Reminder', { exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await page.keyboard.press('a')
  await expect(page.getByLabel('New subtask')).toBeFocused()
})

test('? shows a cheat sheet of the shortcuts and Esc closes it', async ({ page }) => {
  await openTasks(page)
  await page.locator('main h1').click()
  await page.keyboard.press('?')
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(sheet).toContainText('Next task')
  await expect(sheet).toContainText('Delete the task')
  await expect(sheet).toContainText('Ctrl+Enter')
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click()
  await expect(sheet).toBeVisible()
})

test('buttons show their shortcut as a hint for mouse users', async ({ page }) => {
  await openTasks(page)
  await expect(
    row(page, 'Call the plumber').getByRole('button', { name: 'Edit', exact: true })
  ).toHaveAttribute('title', /\(e \/ Enter\)/)
  await expect(page.getByPlaceholder('Add task')).toHaveAttribute('title', /\(o\)/)
  await expect(page.getByRole('button', { name: 'Today' })).toHaveAttribute('title', /\(g t\)/)
  await expect(page.getByRole('button', { name: 'Keyboard shortcuts' })).toHaveAttribute(
    'title',
    /\(\?\)/
  )
})

test.describe('on a phone', () => {
  test.use(phone)

  test('the task list fits the screen and the project menu sits behind a button', async ({
    page
  }) => {
    await openTasks(page)
    const width = page.viewportSize()!.width
    const edit = (await page.getByRole('button', { name: 'Edit' }).first().boundingBox())!
    expect(edit.x + edit.width).toBeLessThanOrEqual(width)
    const add = (await page.getByPlaceholder('Add task').boundingBox())!
    expect(add.width).toBeGreaterThan(width * 0.6)
    // top-level tasks line up with the content above them instead of hanging to the right
    const handle = (await rowsOf(page).first().locator('.drag-handle').boundingBox())!
    expect(handle.x - add.x).toBeLessThanOrEqual(12)
    await expect(page.getByRole('button', { name: 'Errands', exact: true })).toBeHidden()
    await page.getByRole('button', { name: 'Menu', exact: true }).click()
    await page.getByRole('button', { name: 'Errands', exact: true }).click()
    await expect(page.getByText('Pay rent')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Errands', exact: true })).toBeHidden()
  })

  test('a link with ?add= opens that project ready to type', async ({ page }) => {
    await page.goto('/tasks?add=errands')
    await expect(page.getByText('Pay rent')).toBeVisible()
    await expect(page.getByPlaceholder('Add task')).toBeFocused()
    await page.keyboard.type('Quick idea')
    await page.keyboard.press('Enter')
    await expect(rowsOf(page).filter({ hasText: 'Quick idea' })).toBeVisible()
  })

  test('a home screen shortcut made from a ?add= link keeps the link', async ({ page }) => {
    await page.goto('/tasks?add=errands')
    await expect(page.getByPlaceholder('Add task')).toBeFocused()
    expect(page.url()).toContain('?add=errands')
    // what the browser reads to make the shortcut: a start_url there replaces the link
    const cdp = await page.context().newCDPSession(page)
    const { data } = await cdp.send('Page.getAppManifest')
    expect(JSON.parse(data || '{}').start_url).toBeUndefined()
  })

  test('a link with an unknown ?add= project says so', async ({ page }) => {
    await page.goto('/tasks?add=nope')
    await expect(page.getByText('No open project named "nope"')).toBeVisible()
    await expect(page.getByPlaceholder('Add task')).not.toBeFocused()
  })

  test.describe('logged out', () => {
    test.use({ storageState: { cookies: [], origins: [] } })
    test('a link with ?add= still works after the login', async ({ page }) => {
      await page.goto('/tasks?add=errands')
      await page.locator('#oc-login-username').fill('admin')
      await page.locator('#oc-login-password').fill('admin')
      await page.getByRole('button', { name: 'Log in' }).click()
      await expect(page.getByText('Pay rent')).toBeVisible()
      await expect(page.getByPlaceholder('Add task')).toBeFocused()
    })
  })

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

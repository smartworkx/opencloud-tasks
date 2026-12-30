// MCP server: the eight task tools, on the same CalDAV rules as the extension (src/caldav.ts).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { DOMParser } from '@xmldom/xmldom'
import { z } from 'zod'
import {
  PROPFIND_PROJECTS,
  REPORT_TASKS,
  complete,
  homeHref,
  newProjectBody,
  newTaskIcs,
  parseFilter,
  parseProjects,
  parseTask,
  parseTasks,
  projectClosedBody,
  setDue,
  setFields,
  setLabels,
  setParent,
  type Project,
  type Task
} from '../src/caldav.ts'

// caldav.ts parses with the browser's DOMParser, which Node lacks
globalThis.DOMParser ??= DOMParser as unknown as typeof globalThis.DOMParser

export interface Config {
  url: string // CalDAV root, e.g. https://host/caldav/
  user: string
  token: string
}

const due = z
  .string()
  .regex(/^(\d{4}-\d\d-\d\d(T([01]\d|2[0-3]):[0-5]\d)?)?$/, 'YYYY-MM-DD or YYYY-MM-DDTHH:MM')
  // rejects dates such as 2027-02-30, which Date would roll over
  .refine((v) => !v || new Date(`${v.slice(0, 10)}T00:00Z`).toJSON()?.startsWith(v.slice(0, 10)), {
    message: 'not a real date'
  })
const priority = z.number().int().min(0).max(9).describe('1 high, 5 medium, 9 low, 0 none')
const labels = z.array(z.string().trim().min(1))
const title = z.string().trim().min(1)
const repeat = z
  .enum(['', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly'])
  .describe('needs a due date; "" stops repeating')
const rruleOf = (r: z.infer<typeof repeat>) => {
  if (r === 'quarterly') return 'FREQ=MONTHLY;INTERVAL=3'
  return r ? `FREQ=${r.toUpperCase()}` : ''
}
// without a due date, completing the task would end it instead of moving it on
function checkRepeat(raw: string) {
  const t = parseTask('', raw)
  if (t.rrule && !t.due) throw new Error('A repeating task needs a due date')
}

const dirOf = (href: string) => href.replace(/[^/]+$/, '')

export function createServer({ url, user, token }: Config, send: typeof fetch = fetch) {
  const authorization = 'Basic ' + Buffer.from(`${user}:${token}`).toString('base64')

  async function dav(
    method: string,
    href: string,
    body?: string,
    headers: Record<string, string> = {}
  ) {
    const res = await send(new URL(href, url), {
      method,
      body,
      headers: {
        Authorization: authorization,
        'Content-Type': 'application/xml; charset=utf-8',
        ...headers
      }
    })
    if (res.status === 412)
      throw new Error('The task changed on the server meanwhile; nothing was written. Try again.')
    if (!res.ok) throw new Error(`${method} ${href} failed: ${res.status} ${res.statusText}`)
    return res
  }
  const xml = async (method: string, href: string, body: string, depth = '1') =>
    (await dav(method, href, body, { Depth: depth })).text()

  let home = ''
  async function projects(): Promise<Project[]> {
    home ||= homeHref(await xml('PROPFIND', url, PROPFIND_PROJECTS), new URL(url).pathname)
    if (!home) throw new Error('No calendar home found under CALDAV_URL')
    return parseProjects(await xml('PROPFIND', home, PROPFIND_PROJECTS))
  }

  function byName(list: Project[], name: string): Project {
    const found = list.filter((p) => p.name.toLowerCase() === name.trim().toLowerCase())
    if (found.length !== 1)
      throw new Error(
        found.length ? `Several projects are named "${name}"` : `No project "${name}"`
      )
    return found[0]
  }

  const tasksIn = async (p: Project) => parseTasks(await xml('REPORT', p.href, REPORT_TASKS))
  const allTasks = async (list: Project[]) => (await Promise.all(list.map(tasksIn))).flat()

  function find(tasks: Task[], uid: string): Task {
    const t = tasks.find((x) => x.uid === uid)
    if (!t) throw new Error(`No task with uid "${uid}"`)
    return t
  }

  /** The stored text and its ETag, read right before a write. */
  async function read(href: string) {
    const res = await dav('GET', href)
    const etag = res.headers.get('etag')
    if (!etag) throw new Error('The server sent no ETag, so a safe write is not possible')
    return { raw: await res.text(), etag }
  }
  const put = (href: string, raw: string, condition: Record<string, string>) =>
    dav('PUT', href, raw, { 'Content-Type': 'text/calendar; charset=utf-8', ...condition })

  /**
   * Copy the tasks to another project and only then delete the originals; returns the new hrefs.
   * head is a new task above them: it is written first and dropped again if no original was deleted.
   */
  async function move(
    sources: { href: string; raw: string; etag: string }[],
    target: Project,
    head?: { href: string; raw: string }
  ) {
    const hrefs = sources.map((s) => target.href + s.href.slice(dirOf(s.href).length))
    let copied = 0
    let removed = 0
    let headWritten = false
    try {
      if (head) {
        await put(head.href, head.raw, { 'If-None-Match': '*' })
        headWritten = true
      }
      for (; copied < sources.length; copied++)
        await put(hrefs[copied], sources[copied].raw, { 'If-None-Match': '*' })
      for (; removed < sources.length; removed++)
        await dav('DELETE', sources[removed].href, undefined, {
          'If-Match': sources[removed].etag
        })
    } catch (e) {
      // drop the copies whose original is still there
      for (const href of hrefs.slice(removed, copied)) await dav('DELETE', href)
      if (headWritten && !removed) await dav('DELETE', head!.href)
      throw new Error(`Moved ${removed} of ${sources.length} tasks. ${(e as Error).message}`)
    }
    return hrefs
  }

  const view = (t: Task, list: Project[]) => ({
    uid: t.uid,
    title: t.summary,
    project: list.find((p) => p.href === dirOf(t.href))?.name ?? '',
    description: t.description,
    due: t.due,
    priority: t.priority,
    labels: t.labels,
    repeat: t.rrule,
    parent: t.parent,
    created: /^CREATED:(.*)$/m.exec(t.raw)?.[1].trim() ?? ''
  })

  const server = new McpServer({ name: 'opencloud-tasks', version: '1.0.0' })
  const reply = (v: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(v) }] })

  server.registerTool(
    'list_projects',
    { description: 'All projects (task lists) with their name and whether they are closed.' },
    async () => reply((await projects()).map(({ name, closed }) => ({ name, closed })))
  )

  server.registerTool(
    'list_tasks',
    {
      description:
        'Open tasks, dated and undated. Without a project: those of all open projects. ' +
        'filter uses the saved-filter syntax: today, overdue, tomorrow, no date, "N days", p1-p4, ' +
        '@label, #project, search: text, combined with & | ! and parentheses.',
      inputSchema: { project: z.string().optional(), filter: z.string().optional() }
    },
    async ({ project, filter }) => {
      const list = await projects()
      const name = (t: Task) => view(t, list).project
      const match = filter ? parseFilter(filter, { now: new Date(), project: name }) : () => true
      if (!match) throw new Error(`Invalid filter query: ${filter}`)
      const from = project ? [byName(list, project)] : list.filter((p) => !p.closed)
      const tasks = (await allTasks(from)).filter((t) => !t.completed && match(t))
      return reply(tasks.sort((a, b) => a.order - b.order).map((t) => view(t, list)))
    }
  )

  server.registerTool(
    'add_task',
    {
      description:
        'Add a task. Without project it goes to the project of the parent, else the first open one.',
      inputSchema: {
        title,
        project: z.string().optional(),
        due: due.optional(),
        priority: priority.optional(),
        labels: labels.optional(),
        repeat: repeat.optional(),
        parent: z.string().optional().describe('uid of the parent task')
      }
    },
    async (a) => {
      const list = await projects()
      let target = a.project ? byName(list, a.project) : list.find((p) => !p.closed)
      if (a.parent) {
        const parent = find(await allTasks(list), a.parent)
        const of = list.find((p) => p.href === dirOf(parent.href))
        if (a.project && of !== target) throw new Error('The parent is in another project')
        target = of
      }
      if (!target) throw new Error('There is no open project; add one first')
      const order = Math.max(0, ...(await tasksIn(target)).map((t) => t.order)) + 1
      const uid = crypto.randomUUID()
      let raw = newTaskIcs(uid, a.title, order, new Date(), a.parent)
      if (a.priority) raw = setFields(raw, { priority: a.priority })
      if (a.labels) raw = setLabels(raw, a.labels)
      if (a.due) raw = setDue(raw, a.due, Intl.DateTimeFormat().resolvedOptions().timeZone)
      if (a.repeat) {
        raw = setFields(raw, { rrule: rruleOf(a.repeat) })
        checkRepeat(raw)
      }
      const href = `${target.href}${uid}.ics`
      await put(href, raw, { 'If-None-Match': '*' })
      return reply(view(parseTask(href, raw), list))
    }
  )

  server.registerTool(
    'update_task',
    {
      description:
        'Change a task. Only the given fields change; labels replaces all labels; due "" removes the date. ' +
        'project moves the task and its subtasks.',
      inputSchema: {
        uid: z.string(),
        title: title.optional(),
        description: z.string().optional(),
        due: due.optional(),
        priority: priority.optional(),
        labels: labels.optional(),
        repeat: repeat.optional(),
        project: z.string().optional()
      }
    },
    async (a) => {
      const list = await projects()
      const tasks = await allTasks(list)
      const task = find(tasks, a.uid)
      const target = a.project ? byName(list, a.project) : undefined
      const current = await read(task.href)
      let raw = setFields(current.raw, {
        summary: a.title,
        description: a.description,
        priority: a.priority,
        rrule: a.repeat === undefined ? undefined : rruleOf(a.repeat)
      })
      if (a.labels) raw = setLabels(raw, a.labels)
      if (a.due !== undefined)
        raw = setDue(raw, a.due, Intl.DateTimeFormat().resolvedOptions().timeZone)
      if (a.repeat) checkRepeat(raw)

      if (!target || target.href === dirOf(task.href)) {
        await put(task.href, raw, { 'If-Match': current.etag })
        return reply(view(parseTask(task.href, raw), list))
      }

      // like the extension: copy the task and everything below it, then delete the originals
      const moving = [task]
      for (let i = 0; i < moving.length; i++)
        moving.push(
          ...tasks.filter(
            (x) =>
              x.parent === moving[i].uid &&
              dirOf(x.href) === dirOf(task.href) &&
              !moving.includes(x)
          )
        )
      const sources = [
        { ...current, href: task.href, raw: setParent(raw, '') }, // the new project does not have its parent
        ...(await Promise.all(
          moving.slice(1).map(async (t) => ({ ...t, ...(await read(t.href)) }))
        ))
      ]
      const [moved] = await move(sources, target)
      return reply(view(parseTask(moved, sources[0].raw), list))
    }
  )

  server.registerTool(
    'complete_task',
    {
      description: 'Tick off a task. A repeating task moves to its next date and stays open.',
      inputSchema: { uid: z.string() }
    },
    async ({ uid }) => {
      const task = find(await allTasks(await projects()), uid)
      const current = await read(task.href)
      const done = complete(current.raw)
      await put(task.href, done.raw, { 'If-Match': current.etag })
      const after = parseTask(task.href, done.raw)
      return reply({ uid, completed: !done.rescheduled, due: after.due })
    }
  )

  server.registerTool(
    'add_project',
    { description: 'Create a project (task list).', inputSchema: { name: title } },
    async ({ name }) => {
      const list = await projects()
      if (list.some((p) => p.name.toLowerCase() === name.toLowerCase()))
        throw new Error(`A project "${name}" already exists`)
      const order = Math.max(0, ...list.map((p) => p.order)) + 1
      await dav('MKCOL', `${home}${crypto.randomUUID()}/`, newProjectBody(name, order))
      return reply({ name, closed: false })
    }
  )

  server.registerTool(
    'close_project',
    {
      description: 'Close (archive) a project. Its tasks are kept.',
      inputSchema: { name: z.string() }
    },
    async ({ name }) => {
      const p = byName(await projects(), name)
      await dav('PROPPATCH', p.href, projectClosedBody(true))
      return reply({ name: p.name, closed: true })
    }
  )

  server.registerTool(
    'park_project',
    {
      description:
        'Convert a project to one task in another project (such as someday), with all its tasks ' +
        'and its goal below it, and close the project.',
      inputSchema: { name: z.string(), target: z.string() }
    },
    async (a) => {
      const list = await projects()
      const project = byName(list, a.name)
      const target = byName(list, a.target)
      if (target === project) throw new Error('A project cannot be parked in itself')
      if (target.closed) throw new Error(`The project "${target.name}" is closed`)
      const tasks = await tasksIn(project)
      const uids = new Set(tasks.map((t) => t.uid))
      const order = Math.max(0, ...(await tasksIn(target)).map((t) => t.order)) + 1
      const uid = crypto.randomUUID()
      const head = {
        href: `${target.href}${uid}.ics`,
        raw: newTaskIcs(uid, project.name, order)
      }
      const sources = await Promise.all(
        tasks.map(async (t) => {
          const current = await read(t.href)
          const raw = uids.has(t.parent) ? current.raw : setParent(current.raw, uid)
          return { href: t.href, etag: current.etag, raw }
        })
      )
      await move(sources, target, head)
      await dav('PROPPATCH', project.href, projectClosedBody(true))
      return reply(view(parseTask(head.href, head.raw), list))
    }
  )

  return server
}

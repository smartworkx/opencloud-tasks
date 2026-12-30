import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { DOMParser } from '@xmldom/xmldom'
import { createServer } from '../../mcp/server'
import { parseTask } from '../../src/caldav'

// the parser the server uses under Node, not the test environment's
vi.stubGlobal('DOMParser', DOMParser)

const todo = (uid: string, extra: string[] = []) =>
  [
    'BEGIN:VCALENDAR',
    'BEGIN:VTODO',
    `UID:${uid}`,
    `SUMMARY:${uid}`,
    ...extra,
    'END:VTODO',
    'END:VCALENDAR',
    ''
  ].join('\r\n')

// an in-memory CalDAV server: just enough of the methods and conditions the tools use
function fakeCalDav() {
  const lists = new Map([
    ['/caldav/u/todo/', { name: 'todo', closed: false }],
    ['/caldav/u/house/', { name: 'house', closed: false }],
    ['/caldav/u/old/', { name: 'old', closed: true }]
  ])
  const files = new Map<string, { raw: string; etag: number }>()
  const store = (href: string, raw: string) =>
    files.set(href, { raw, etag: (files.get(href)?.etag ?? 0) + 1 })
  const hooks = { afterGet: (() => {}) as (href: string) => void }
  const multistatus = (inner: string) =>
    new Response(`<d:multistatus xmlns:d="DAV:">${inner}</d:multistatus>`, { status: 207 })
  const response = (href: string, props: string) =>
    `<d:response><d:href>${href}</d:href><d:propstat><d:prop>${props}</d:prop></d:propstat></d:response>`

  const handle = (input: URL, init: RequestInit) => {
    const href = input.pathname
    const body = String(init.body ?? '')
    const headers = init.headers as Record<string, string>
    const file = files.get(href)
    const stale =
      (headers['If-Match'] && headers['If-Match'] !== `"${file?.etag}"`) ||
      (headers['If-None-Match'] && file)
    if (stale) return new Response(null, { status: 412 })
    switch (init.method) {
      case 'PROPFIND':
        if (href === '/caldav/')
          return multistatus(response('/caldav/', '') + response('/caldav/u/', ''))
        return multistatus(
          [...lists]
            .map(([h, p]) =>
              response(
                h,
                `<d:resourcetype><c:calendar xmlns:c="urn:ietf:params:xml:ns:caldav"/></d:resourcetype><d:displayname>${p.name}</d:displayname><t:closed xmlns:t="urn:opencloud-tasks">${p.closed}</t:closed>`
              )
            )
            .join('')
        )
      case 'REPORT':
        return multistatus(
          [...files]
            .filter(([h]) => h.startsWith(href))
            .map(([h, f]) => response(h, `<c:calendar-data xmlns:c="x">${f.raw}</c:calendar-data>`))
            .join('')
        )
      case 'GET': {
        const res = new Response(file!.raw, { headers: { ETag: `"${file!.etag}"` } })
        hooks.afterGet(href)
        return res
      }
      case 'PUT':
        store(href, body)
        return new Response(null, { status: 201 })
      case 'DELETE':
        files.delete(href)
        return new Response(null, { status: 204 })
      case 'MKCOL':
        lists.set(href, {
          name: /<displayname>(.*)<\/displayname>/.exec(body)![1],
          closed: false
        })
        return new Response(null, { status: 201 })
      case 'PROPPATCH':
        lists.get(href)!.closed = body.includes('<t:closed>true<')
        return multistatus('')
    }
    throw new Error(`unexpected ${init.method}`)
  }
  const send = ((input: URL, init: RequestInit) =>
    Promise.resolve(handle(input, init))) as unknown as typeof fetch

  return { files, store, lists, hooks, send }
}

async function setup() {
  const dav = fakeCalDav()
  const server = createServer({ url: 'https://dav.test/caldav/', user: 'u', token: 't' }, dav.send)
  const client = new Client({ name: 'test', version: '1' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(a), client.connect(b)])
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args })
    const text = (r.content as { text: string }[])[0].text
    if (r.isError) throw new Error(text)
    return JSON.parse(text)
  }
  const get = (href: string) => parseTask(href, dav.files.get(href)!.raw)
  return { dav, call, get }
}

const RICH = [
  'DUE;VALUE=DATE:20990115',
  'RRULE:FREQ=MONTHLY',
  'X-FOO:bar',
  'BEGIN:VALARM',
  'ACTION:DISPLAY',
  'TRIGGER:-PT1H',
  'END:VALARM'
]

describe('mcp tools', () => {
  it('list_projects gives name and open/closed', async () => {
    const { call } = await setup()
    expect(await call('list_projects')).toContainEqual({ name: 'old', closed: true })
  })

  it('list_tasks filters like a saved filter and includes undated tasks', async () => {
    const { dav, call } = await setup()
    dav.store('/caldav/u/todo/a.ics', todo('a', ['CATEGORIES:next,home']))
    dav.store('/caldav/u/house/b.ics', todo('b', ['CATEGORIES:next', 'RELATED-TO:a']))
    dav.store('/caldav/u/old/c.ics', todo('c', ['CATEGORIES:next,home']))
    dav.store('/caldav/u/todo/d.ics', todo('d', ['STATUS:COMPLETED']))
    const uids = async (args = {}) =>
      (await call('list_tasks', args)).map((t: { uid: string }) => t.uid)
    expect(await uids()).toEqual(['a', 'b'])
    expect(await uids({ filter: '@next & @home' })).toEqual(['a'])
    expect(await uids({ project: 'old' })).toEqual(['c'])
    expect((await call('list_tasks', { project: 'house' }))[0]).toMatchObject({
      parent: 'a',
      labels: ['next'],
      due: '',
      repeat: ''
    })
    await expect(call('list_tasks', { filter: '@a &' })).rejects.toThrow('Invalid filter')
  })

  it('add_task stores every field, in the project of the parent', async () => {
    const { dav, call, get } = await setup()
    dav.store('/caldav/u/house/p.ics', todo('p'))
    const added = await call('add_task', {
      title: 'Paint',
      parent: 'p',
      due: '2027-01-02',
      priority: 1,
      labels: ['home']
    })
    expect(get(`/caldav/u/house/${added.uid}.ics`)).toMatchObject({
      summary: 'Paint',
      parent: 'p',
      due: '2027-01-02',
      priority: 1,
      labels: ['home']
    })
    await expect(call('add_task', { title: 'x', due: '2027-02-30' })).rejects.toThrow('date')
    await expect(call('add_task', { title: 'x', project: 'nope' })).rejects.toThrow('No project')
  })

  it('update_task keeps unknown properties, reminder and repeat rule, also when moving', async () => {
    const { dav, call, get } = await setup()
    dav.store('/caldav/u/todo/a.ics', todo('a', RICH))
    dav.store('/caldav/u/todo/b.ics', todo('b', ['RELATED-TO:a', 'X-KID:1']))
    await call('update_task', { uid: 'a', title: 'New', description: 'd', labels: ['call'] })
    await call('update_task', { uid: 'a', project: 'house', priority: 5 })
    expect([...dav.files.keys()].sort()).toEqual(['/caldav/u/house/a.ics', '/caldav/u/house/b.ics'])
    const moved = get('/caldav/u/house/a.ics')
    expect(moved).toMatchObject({
      summary: 'New',
      description: 'd',
      labels: ['call'],
      priority: 5,
      rrule: 'FREQ=MONTHLY',
      due: '2099-01-15'
    })
    expect(moved.raw).toContain('X-FOO:bar')
    expect(moved.raw).toContain('TRIGGER:-PT1H')
    expect(get('/caldav/u/house/b.ics').parent).toBe('a')
  })

  it('sets, changes and stops a repeat, and refuses one without a due date', async () => {
    const { dav, call, get } = await setup()
    const { uid } = await call('add_task', {
      title: 'x',
      due: '2099-01-04T20:00',
      repeat: 'weekly'
    })
    const task = () => get([...dav.files.keys()].find((f) => f.includes(uid))!)
    expect(task().rrule).toBe('FREQ=WEEKLY')
    await call('complete_task', { uid })
    expect(task()).toMatchObject({ completed: false, due: '2099-01-11T20:00' })
    await call('update_task', { uid, repeat: 'monthly' })
    expect(task().raw.match(/^RRULE.*$/gm)).toEqual(['RRULE:FREQ=MONTHLY'])
    await call('update_task', { uid, repeat: 'quarterly' })
    expect(task().raw.match(/^RRULE.*$/gm)).toEqual(['RRULE:FREQ=MONTHLY;INTERVAL=3'])
    await call('update_task', { uid, repeat: '' })
    expect(task().rrule).toBe('')
    await expect(call('add_task', { title: 'y', repeat: 'daily' })).rejects.toThrow('due date')
    await expect(call('update_task', { uid, due: '', repeat: 'daily' })).rejects.toThrow('due date')
    expect(task().due).toBe('2099-01-11T20:00')
  })

  it('does not overwrite a concurrent edit', async () => {
    const { dav, call, get } = await setup()
    dav.store('/caldav/u/todo/a.ics', todo('a'))
    dav.hooks.afterGet = (href) => dav.store(href, todo('a', ['X-OTHER:1']))
    await expect(call('update_task', { uid: 'a', title: 'mine' })).rejects.toThrow('meanwhile')
    await expect(call('complete_task', { uid: 'a' })).rejects.toThrow('meanwhile')
    await expect(call('update_task', { uid: 'a', project: 'house' })).rejects.toThrow('Moved 0')
    expect([...dav.files.keys()]).toEqual(['/caldav/u/todo/a.ics'])
    expect(get('/caldav/u/todo/a.ics').summary).toBe('a')
  })

  it('complete_task moves a repeating task to its next date and closes a plain one', async () => {
    const { dav, call, get } = await setup()
    dav.store('/caldav/u/todo/a.ics', todo('a', RICH))
    dav.store('/caldav/u/todo/b.ics', todo('b'))
    expect(await call('complete_task', { uid: 'a' })).toMatchObject({ completed: false })
    expect(get('/caldav/u/todo/a.ics')).toMatchObject({ completed: false, due: '2099-02-15' })
    await call('complete_task', { uid: 'b' })
    expect(get('/caldav/u/todo/b.ics').completed).toBe(true)
  })

  it('add_project and close_project', async () => {
    const { call } = await setup()
    await call('add_project', { name: 'Garden' })
    await expect(call('add_project', { name: 'garden' })).rejects.toThrow('already exists')
    await call('close_project', { name: 'Garden' })
    expect(await call('list_projects')).toContainEqual({ name: 'Garden', closed: true })
  })

  it('park_project makes one task with the whole project below it and closes it', async () => {
    const { dav, call, get } = await setup()
    dav.store('/caldav/u/house/goal.ics', todo('goal', ['CATEGORIES:goal']))
    dav.store('/caldav/u/house/a.ics', todo('a', RICH))
    dav.store('/caldav/u/house/sub.ics', todo('sub', ['RELATED-TO:a']))
    dav.store('/caldav/u/house/done.ics', todo('done', ['STATUS:COMPLETED']))
    dav.store('/caldav/u/todo/x.ics', todo('x', ['X-APPLE-SORT-ORDER:4']))
    const parked = await call('park_project', { name: 'house', target: 'todo' })
    const at = (uid: string) => get(`/caldav/u/todo/${uid}.ics`)
    expect([...dav.files.keys()].sort()).toEqual(
      ['a', 'done', 'goal', 'sub', 'x', parked.uid].map((u) => `/caldav/u/todo/${u}.ics`).sort()
    )
    expect(at(parked.uid)).toMatchObject({ summary: 'house', parent: '', order: 5 })
    expect(at('goal')).toMatchObject({ parent: parked.uid, labels: ['goal'] })
    expect(at('a')).toMatchObject({ parent: parked.uid, due: '2099-01-15' })
    expect(at('done')).toMatchObject({ parent: parked.uid, completed: true })
    expect(at('sub').parent).toBe('a')
    expect(await call('list_projects')).toContainEqual({ name: 'house', closed: true })
  })

  it('park_project leaves everything as it was when a copy fails', async () => {
    const { dav, call } = await setup()
    dav.store('/caldav/u/house/a.ics', todo('a'))
    dav.store('/caldav/u/house/b.ics', todo('b'))
    dav.store('/caldav/u/todo/b.ics', todo('other')) // in the way of the copy of b
    const before = structuredClone([...dav.files])
    await expect(call('park_project', { name: 'house', target: 'todo' })).rejects.toThrow('Moved 0')
    expect([...dav.files]).toEqual(before)
    expect(await call('list_projects')).toContainEqual({ name: 'house', closed: false })
  })

  it('park_project refuses the project itself or a closed one as target', async () => {
    const { call } = await setup()
    await expect(call('park_project', { name: 'house', target: 'House' })).rejects.toThrow('itself')
    await expect(call('park_project', { name: 'house', target: 'old' })).rejects.toThrow('closed')
  })
})

import {
  reorder,
  reorderProjects,
  projectOrderBody,
  projectClosedBody,
  projectNameBody,
  setDue,
  setParent,
  setLabels,
  nextDue,
  complete,
  dueView,
  searchTasks,
  parseFilter,
  boardColumns,
  monthGrid,
  toTemplate,
  fromTemplate,
  newProjectBody,
  parseSettings,
  addSubscription,
  pushBody,
  settingsBody,
  PROPFIND_SETTINGS,
  setFields,
  setOrder,
  nest,
  newTaskIcs,
  parseTask,
  parseTasks,
  parseProjects,
  setDone,
  setReminder
} from '../../src/caldav'

const ics = (extra: string) =>
  `BEGIN:VCALENDAR\r\nBEGIN:VTODO\r\nUID:u1\r\nSUMMARY:Buy\\, milk\r\n${extra}END:VTODO\r\nEND:VCALENDAR\r\n`

describe('caldav', () => {
  it('parses a task', () => {
    const t = parseTask(
      '/x.ics',
      ics('DUE;TZID=Europe/Amsterdam:20260914T193000\r\nPRIORITY:1\r\nX-APPLE-SORT-ORDER:7\r\n')
    )
    expect(t).toMatchObject({
      summary: 'Buy, milk',
      due: '2026-09-14T19:30',
      priority: 1,
      order: 7,
      completed: false
    })
  })

  it('nests subtasks under their parent and sorts by order', () => {
    const mk = (uid: string, order: number, parent = '') =>
      parseTask(
        `/${uid}`,
        `BEGIN:VTODO\r\nUID:${uid}\r\nSUMMARY:${uid}\r\nX-APPLE-SORT-ORDER:${order}\r\n${parent ? `RELATED-TO;RELTYPE=PARENT:${parent}\r\n` : ''}END:VTODO`
      )
    const out = nest([mk('b', 2), mk('child', 5, 'a'), mk('a', 1)])
    expect(out.map((o) => `${o.depth}${o.task.uid}`)).toEqual(['0a', '1child', '0b'])
  })

  it('completes and reopens without dropping other properties', () => {
    const done = setDone(
      ics('RRULE:FREQ=MONTHLY\r\nX-FOO:bar\r\n'),
      true,
      new Date('2026-12-18T10:00:00Z')
    )
    expect(done).toContain('STATUS:COMPLETED')
    expect(done).toContain('COMPLETED:20261218T100000Z')
    expect(done).toContain('RRULE:FREQ=MONTHLY')
    expect(done).toContain('X-FOO:bar')
    expect(setDone(done, false)).toContain('STATUS:NEEDS-ACTION')
    expect(setDone(done, false)).not.toContain('COMPLETED:')
  })

  it('creates a task and reads it back', () => {
    expect(parseTask('/n', newTaskIcs('n1', 'a; b', 3)).summary).toBe('a; b')
  })

  it('reads projects and tasks from multistatus', () => {
    const ms = (inner: string) =>
      `<multistatus xmlns="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">${inner}</multistatus>`
    expect(
      parseProjects(
        ms(
          '<response><href>/caldav/u/todo/</href><propstat><prop><displayname>Inbox</displayname><resourcetype><collection/><c:calendar/></resourcetype></prop></propstat></response><response><href>/caldav/u/</href><propstat><prop><resourcetype><collection/></resourcetype></prop></propstat></response>'
        )
      )
    ).toEqual([{ href: '/caldav/u/todo/', name: 'Inbox', order: 0, closed: false }])
    expect(
      parseTasks(
        ms(
          `<response><href>/a.ics</href><propstat><prop><c:calendar-data>${ics('')}</c:calendar-data></prop></propstat></response>`
        )
      )
    ).toHaveLength(1)
  })
})

describe('reorder', () => {
  const mk = (uid: string, order: number, parent = '') =>
    parseTask(
      `/x/${uid}.ics`,
      [
        'BEGIN:VCALENDAR',
        'BEGIN:VTODO',
        `UID:${uid}`,
        `SUMMARY:${uid}`,
        `X-APPLE-SORT-ORDER:${order}`,
        ...(parent ? [`RELATED-TO;RELTYPE=PARENT:${parent}`] : []),
        'END:VTODO',
        'END:VCALENDAR',
        ''
      ].join('\r\n')
    )
  const tasks = [mk('a', 1), mk('b', 4), mk('c', 5), mk('a1', 2, 'a'), mk('a2', 3, 'a')]
  const apply = (changes: ReturnType<typeof reorder>) =>
    nest(
      tasks.map((t) => ({
        ...t,
        order: changes.find((c) => c.task.uid === t.uid)?.order ?? t.order
      }))
    ).map((r) => r.task.uid)

  it('moves a task before another and keeps nesting', () => {
    expect(apply(reorder(tasks, 'c', 'b'))).toEqual(['a', 'a1', 'a2', 'c', 'b'])
  })
  it('moves a task after the last one', () => {
    expect(apply(reorder(tasks, 'a', 'c', true))).toEqual(['b', 'c', 'a', 'a1', 'a2'])
  })
  it('only reorders siblings and only returns changes', () => {
    expect(reorder(tasks, 'a1', 'b')).toEqual([])
    expect(reorder(tasks, 'a2', 'a1').map((c) => c.task.uid)).toEqual(['a2', 'a1'])
  })
  it('setOrder replaces the sort order and keeps the rest', () => {
    const out = setOrder(tasks[0].raw, 9)
    expect(parseTask('/x/a.ics', out).order).toBe(9)
    expect(out).toContain('SUMMARY:a')
    expect(out.match(/X-APPLE-SORT-ORDER/g)).toHaveLength(1)
  })
})

describe('projects', () => {
  const xml = (items: [string, string, string][]) =>
    `<multistatus xmlns="DAV:" xmlns:ICAL="http://apple.com/ns/ical/">${items
      .map(
        ([h, n, o]) =>
          `<response><href>${h}</href><propstat><prop><displayname>${n}</displayname><resourcetype><collection/><calendar xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype>${o ? `<ICAL:calendar-order>${o}</ICAL:calendar-order>` : ''}</prop></propstat></response>`
      )
      .join('')}</multistatus>`

  it('reads and sorts by calendar-order', () => {
    const ps = parseProjects(
      xml([
        ['/a/', 'A', '2'],
        ['/b/', 'B', '1'],
        ['/c/', 'C', '']
      ])
    )
    expect(ps.map((p) => p.name)).toEqual(['C', 'B', 'A'])
  })
  it('reorders projects, also when none has an order yet', () => {
    const ps = parseProjects(
      xml([
        ['/a/', 'A', ''],
        ['/b/', 'B', ''],
        ['/c/', 'C', '']
      ])
    )
    const changes = reorderProjects(ps, '/c/', '/a/')
    expect(changes.map((c) => [c.project.name, c.order])).toEqual([
      ['C', 1],
      ['A', 2],
      ['B', 3]
    ])
    expect(reorderProjects(ps, '/c/', '/c/')).toEqual([])
  })
  it('reads the closed flag from the custom property', () => {
    const closed = `<multistatus xmlns="DAV:"><response><href>/a/</href><propstat><prop><displayname>A</displayname><resourcetype><collection/><calendar xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype><closed xmlns="urn:opencloud-tasks">true</closed></prop></propstat></response><response><href>/b/</href><propstat><prop><displayname>B</displayname><resourcetype><collection/><calendar xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype></prop></propstat></response></multistatus>`
    expect(parseProjects(closed).map((p) => [p.name, p.closed])).toEqual([
      ['A', true],
      ['B', false]
    ])
  })
  it('builds the closed PROPPATCH body', () => {
    expect(projectClosedBody(true)).toContain('>true</')
    expect(projectClosedBody(false)).toContain('>false</')
  })
  it('escapes the name in the rename PROPPATCH body', () => {
    expect(projectNameBody('Fish & <chips>')).toContain(
      '<d:displayname>Fish &amp; &lt;chips&gt;</d:displayname>'
    )
  })
  it('builds the PROPPATCH body', () => {
    expect(projectOrderBody(3)).toContain('<a:calendar-order>3</a:calendar-order>')
  })
})

describe('setDue', () => {
  const base = (extra = '') =>
    `BEGIN:VCALENDAR\r\nBEGIN:VTODO\r\nUID:d1\r\nSUMMARY:Pay rent\r\nPRIORITY:1\r\n${extra}END:VTODO\r\nEND:VCALENDAR\r\n`

  it('sets a date without a time', () => {
    const out = setDue(base(), '2027-05-01', 'Europe/Amsterdam')
    expect(out).toContain('DUE;VALUE=DATE:20270501')
    expect(parseTask('/x.ics', out).due).toBe('2027-05-01')
  })
  it('sets a date with a time in the given time zone', () => {
    const out = setDue(base(), '2027-05-01T09:30', 'Europe/Amsterdam')
    expect(out).toContain('DUE;TZID=Europe/Amsterdam:20270501T093000')
    expect(parseTask('/x.ics', out).due).toBe('2027-05-01T09:30')
  })
  it('replaces an existing due date and keeps the other properties', () => {
    const out = setDue(base('DUE;TZID=Europe/Amsterdam:20260914T193000\r\n'), '2027-01-02', 'UTC')
    expect(out.match(/^DUE/gm)).toHaveLength(1)
    expect(out).toContain('SUMMARY:Pay rent')
    expect(out).toContain('PRIORITY:1')
  })
  it('clears the due date with an empty value', () => {
    const out = setDue(base('DUE;VALUE=DATE:20260914\r\n'), '', 'UTC')
    expect(out).not.toContain('DUE')
    expect(parseTask('/x.ics', out).due).toBe('')
  })
})

describe('setFields', () => {
  const raw =
    'BEGIN:VCALENDAR\r\nBEGIN:VTODO\r\nUID:f1\r\nSUMMARY:Old\r\nDESCRIPTION:old\r\n notes\r\nPRIORITY:1\r\nRRULE:FREQ=MONTHLY\r\nEND:VTODO\r\nEND:VCALENDAR\r\n'

  it('changes title, notes and priority and keeps unknown properties', () => {
    const out = parseTask(
      '/x.ics',
      setFields(raw, { summary: 'New, title', description: 'a\nb', priority: 5 })
    )
    expect(out.summary).toBe('New, title')
    expect(out.description).toBe('a\nb')
    expect(out.priority).toBe(5)
    expect(out.raw).toContain('RRULE:FREQ=MONTHLY')
    expect(out.raw.match(/^SUMMARY/gm)).toHaveLength(1)
  })
  it('leaves fields that are not given alone', () => {
    const out = parseTask('/x.ics', setFields(raw, { priority: 0 }))
    expect(out.summary).toBe('Old')
    expect(out.description).toBe('oldnotes') // folded line: the continuation's leading space is dropped (RFC 5545)
    expect(out.priority).toBe(0)
    expect(out.raw).not.toContain('PRIORITY')
  })
  it('removes the notes when empty', () => {
    expect(setFields(raw, { description: '' })).not.toContain('DESCRIPTION')
  })
})

const vtodo = (lines: string[]) =>
  `BEGIN:VCALENDAR\r\nBEGIN:VTODO\r\nUID:u\r\nSUMMARY:T\r\n${lines.map((l) => l + '\r\n').join('')}END:VTODO\r\nEND:VCALENDAR\r\n`

describe('subtasks', () => {
  it('creates a task under a parent', () => {
    const t = parseTask('/x.ics', newTaskIcs('c1', 'Child', 3, new Date(), 'p1'))
    expect(t.parent).toBe('p1')
  })
  it('sets, changes and removes the parent and keeps other relations', () => {
    const raw = vtodo(['RELATED-TO;RELTYPE=PARENT:a', 'RELATED-TO;RELTYPE=SIBLING:s'])
    expect(parseTask('/x', setParent(raw, 'b')).parent).toBe('b')
    const none = setParent(raw, '')
    expect(none).not.toContain('PARENT')
    expect(none).toContain('RELTYPE=SIBLING:s')
  })
})

describe('labels', () => {
  it('reads and writes CATEGORIES', () => {
    expect(parseTask('/x', vtodo(['CATEGORIES:home,urgent'])).labels).toEqual(['home', 'urgent'])
    const out = setLabels(vtodo(['CATEGORIES:old']), ['a', 'b'])
    expect(parseTask('/x', out).labels).toEqual(['a', 'b'])
    expect(setLabels(out, [])).not.toContain('CATEGORIES')
  })
})

describe('nextDue', () => {
  const now = new Date(2026, 11, 18, 12) // 18 Dec 2026, local time
  it.each([
    ['2099-01-15', 'FREQ=DAILY', '2099-01-16'],
    ['2099-01-15', 'FREQ=WEEKLY;INTERVAL=2', '2099-01-29'],
    ['2099-01-31', 'FREQ=MONTHLY', '2099-02-28'],
    ['2099-01-15', 'FREQ=MONTHLY;BYMONTHDAY=25', '2099-01-25'],
    ['2099-01-25', 'FREQ=MONTHLY;BYMONTHDAY=25', '2099-02-25'],
    ['2099-01-15', 'FREQ=YEARLY', '2100-01-15'],
    ['2099-01-15T09:30', 'FREQ=DAILY', '2099-01-16T09:30'],
    ['2099-01-05', 'FREQ=WEEKLY;BYDAY=MO,TH', '2099-01-08'] // 5 Jan 2099 is a Monday
  ])('%s %s -> %s', (due, rule, want) => {
    expect(nextDue(due, rule, now)).toBe(want)
  })
  it('skips occurrences that are already in the past', () => {
    expect(nextDue('2026-10-15', 'FREQ=MONTHLY', now)).toBe('2027-01-15')
  })
  it('gives up on rules it does not know', () => {
    expect(nextDue('2099-01-15', 'FREQ=HOURLY', now)).toBe('')
  })
})

describe('complete', () => {
  const now = new Date(2026, 11, 18, 12)
  it('moves a repeating task to the next date and keeps it open, keeping the time zone', () => {
    const raw = vtodo(['DUE;TZID=Europe/Amsterdam:20990115T093000', 'RRULE:FREQ=MONTHLY'])
    const r = complete(raw, now)
    expect(r.rescheduled).toBe(true)
    expect(r.raw).toContain('DUE;TZID=Europe/Amsterdam:20990215T093000')
    expect(parseTask('/x', r.raw).completed).toBe(false)
  })
  it('completes a plain task', () => {
    const r = complete(vtodo(['DUE;VALUE=DATE:20990115']), now)
    expect(r.rescheduled).toBe(false)
    expect(parseTask('/x', r.raw).completed).toBe(true)
  })
  it('completes a repeating task without a due date', () => {
    expect(complete(vtodo(['RRULE:FREQ=DAILY']), now).rescheduled).toBe(false)
  })
})

describe('views', () => {
  const now = new Date(2026, 11, 18, 12)
  const mk = (summary: string, extra: string[] = []) =>
    parseTask(
      `/p/${summary}.ics`,
      vtodo([`X-DUMMY:1`, ...extra]).replace('SUMMARY:T', `SUMMARY:${summary}`)
    )
  const tasks = [
    mk('overdue', ['DUE;VALUE=DATE:20200101']),
    mk('today', ['DUE;VALUE=DATE:20261218']),
    mk('soon', ['DUE;VALUE=DATE:20261219']),
    mk('later', ['DUE;VALUE=DATE:20990101']),
    mk('nodate'),
    mk('done', ['DUE;VALUE=DATE:20200101', 'STATUS:COMPLETED']),
    mk('Pay rent', ['CATEGORIES:home', 'DESCRIPTION:landlord'])
  ]
  it('today lists overdue and today, oldest first, without completed', () => {
    expect(dueView(tasks, 'today', now).map((t) => t.summary)).toEqual(['overdue', 'today'])
  })
  it('upcoming lists later dates in date order', () => {
    expect(dueView(tasks, 'upcoming', now).map((t) => t.summary)).toEqual(['soon', 'later'])
  })
  it('search matches title, notes and labels, ignoring case and completed tasks', () => {
    expect(searchTasks(tasks, 'RENT').map((t) => t.summary)).toEqual(['Pay rent'])
    expect(searchTasks(tasks, 'landlord')).toHaveLength(1)
    expect(searchTasks(tasks, 'home')).toHaveLength(1)
    expect(searchTasks(tasks, 'done')).toHaveLength(0)
    expect(searchTasks(tasks, ' ')).toHaveLength(0)
  })
})

describe('filters', () => {
  const now = new Date(2026, 11, 18, 12)
  const mk = (summary: string, extra: string[] = []) =>
    parseTask(`/p/${summary}.ics`, vtodo(extra).replace('SUMMARY:T', `SUMMARY:${summary}`))
  const tasks = [
    mk('overdue p1', ['DUE;VALUE=DATE:20200101', 'PRIORITY:1']),
    mk('today', ['DUE;VALUE=DATE:20261218']),
    mk('tomorrow', ['DUE;VALUE=DATE:20261219', 'CATEGORIES:home']),
    mk('in a week', ['DUE;VALUE=DATE:20261224', 'PRIORITY:5']),
    mk('nodate', ['CATEGORIES:home,work']),
    mk('done', ['DUE;VALUE=DATE:20261218', 'STATUS:COMPLETED'])
  ]
  const run = (q: string) => {
    const f = parseFilter(q, { now, project: () => 'Inbox' })
    return f && tasks.filter((t) => !t.completed && f(t)).map((t) => t.summary)
  }
  it('matches dates', () => {
    expect(run('today')).toEqual(['today'])
    expect(run('overdue')).toEqual(['overdue p1'])
    expect(run('tomorrow')).toEqual(['tomorrow'])
    expect(run('no date')).toEqual(['nodate'])
    expect(run('7 days')).toEqual(['today', 'tomorrow', 'in a week'])
  })
  it('matches priority, labels and project', () => {
    expect(run('p1')).toEqual(['overdue p1'])
    expect(run('p2')).toEqual(['in a week'])
    expect(run('p4')).toEqual(['today', 'tomorrow', 'nodate'])
    expect(run('@home')).toEqual(['tomorrow', 'nodate'])
    expect(run('#inbox')).toHaveLength(5)
    expect(run('#elsewhere')).toEqual([])
    expect(run('search: week')).toEqual(['in a week'])
  })
  it('combines with & | ! and parentheses', () => {
    expect(run('@home & !no date')).toEqual(['tomorrow'])
    expect(run('p1 | today')).toEqual(['overdue p1', 'today'])
    expect(run('(p1 | today) & overdue')).toEqual(['overdue p1'])
  })
  it('rejects what it does not understand', () => {
    expect(run('')).toBeUndefined()
    expect(run('nonsense')).toBeUndefined()
    expect(run('today &')).toBeUndefined()
    expect(run('(today')).toBeUndefined()
  })
})

describe('board and calendar', () => {
  const mk = (summary: string, extra: string[], order: number) =>
    parseTask(
      `/p/${summary}.ics`,
      vtodo([`X-APPLE-SORT-ORDER:${order}`, ...extra]).replace('SUMMARY:T', `SUMMARY:${summary}`)
    )
  it('groups open tasks into columns by their first label, no label first', () => {
    const cols = boardColumns([
      mk('a', ['CATEGORIES:work'], 1),
      mk('b', [], 2),
      mk('c', ['CATEGORIES:home'], 3),
      mk('d', ['CATEGORIES:work'], 4),
      mk('x', ['STATUS:COMPLETED'], 5)
    ])
    expect(cols.map((c) => [c.name, c.tasks.map((t) => t.summary)])).toEqual([
      ['', ['b']],
      ['work', ['a', 'd']],
      ['home', ['c']]
    ])
  })
  it('lays out a month in weeks starting on Monday and puts tasks on their date', () => {
    const grid = monthGrid(2026, 11, [mk('rent', ['DUE;VALUE=DATE:20261218'], 1)]) // December 2026
    expect(grid[0][0].date).toBe('2026-11-30') // Monday before Tue 1 Dec
    expect(grid.every((w) => w.length === 7)).toBe(true)
    const day = grid.flat().find((d) => d.date === '2026-12-18')!
    expect(day.tasks.map((t) => t.summary)).toEqual(['rent'])
    expect(day.inMonth).toBe(true)
    expect(grid.flat().find((d) => d.date === '2026-11-30')!.inMonth).toBe(false)
  })
})

describe('templates and new projects', () => {
  const mk = (summary: string, uid: string, extra: string[], order: number) =>
    parseTask(
      `/p/${uid}.ics`,
      vtodo([`X-APPLE-SORT-ORDER:${order}`, ...extra])
        .replace('UID:u', `UID:${uid}`)
        .replace('SUMMARY:T', `SUMMARY:${summary}`)
    )
  const tasks = [
    mk('Parent', 'p', ['PRIORITY:1', 'DUE;VALUE=DATE:20261218', 'DESCRIPTION:notes'], 1),
    mk('Child', 'c', ['RELATED-TO;RELTYPE=PARENT:p', 'CATEGORIES:work'], 2),
    mk('Done', 'd', ['STATUS:COMPLETED'], 3)
  ]
  it('keeps structure, notes, priority and labels, and drops dates and finished tasks', () => {
    const tpl = toTemplate('Weekly', tasks)
    expect(tpl.tasks).toHaveLength(2)
    const made = fromTemplate(tpl).map((m) => parseTask('/x', m.ics))
    const parent = made.find((t) => t.summary === 'Parent')!
    const child = made.find((t) => t.summary === 'Child')!
    expect(parent.priority).toBe(1)
    expect(parent.description).toBe('notes')
    expect(parent.due).toBe('')
    expect(child.parent).toBe(parent.uid)
    expect(child.labels).toEqual(['work'])
    expect(parent.uid).not.toBe('p')
    expect(parent.completed).toBe(false)
  })
  it('builds a MKCOL body that escapes the name and allows tasks only', () => {
    const body = newProjectBody('Fish & <chips>', 3)
    expect(body).toContain('Fish &amp; &lt;chips&gt;')
    expect(body).toContain('name="VTODO"')
    expect(body).toContain('>3<')
  })
})

describe('synced settings', () => {
  // what Radicale returns for a PROPFIND on the home: the PROPPATCH value comes back XML-escaped
  const reply = (value: string) =>
    `<multistatus xmlns="DAV:" xmlns:t="urn:opencloud-tasks"><response><href>/caldav/u/</href><propstat><prop><t:settings>${value}</t:settings></prop><status>HTTP/1.1 200 OK</status></propstat></response></multistatus>`
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const tpl = {
    name: 'Chores',
    tasks: [{ summary: 'A & B', description: '', priority: 1, labels: ['x'], parent: -1 }]
  }
  const settings = { filters: [{ name: 'Late <urgent>', query: 'p1 & overdue' }], templates: [tpl] }

  it('writes the settings as escaped JSON in our namespace and reads them back', () => {
    const body = settingsBody(settings)
    expect(body).toContain('urn:opencloud-tasks')
    expect(body).not.toContain('<urgent>')
    const value = body.match(/<t:settings>(.*)<\/t:settings>/s)![1]
    expect(parseSettings(reply(value))).toEqual(settings)
  })
  it('asks for the property', () => {
    expect(PROPFIND_SETTINGS).toContain('<t:settings/>')
  })
  it.each([
    ['nothing stored', ''],
    ['not JSON', esc('{oops')],
    ['wrong shape', esc('{"filters":"x","templates":3}')]
  ])('falls back to empty when %s', (_n, value) => {
    expect(parseSettings(reply(value))).toEqual({ filters: [], templates: [] })
  })
  it('drops entries that are not filters or templates', () => {
    const bad = esc(
      JSON.stringify({
        filters: [{ name: 'ok', query: 'p1' }, { name: 1 }, 5],
        templates: [tpl, { name: 'no tasks' }]
      })
    )
    expect(parseSettings(reply(bad))).toEqual({
      filters: [{ name: 'ok', query: 'p1' }],
      templates: [tpl]
    })
  })
})

describe('reminders', () => {
  const todo = (...lines: string[]) =>
    [
      'BEGIN:VCALENDAR',
      'BEGIN:VTODO',
      'UID:r1',
      'SUMMARY:Pay rent',
      ...lines,
      'END:VTODO',
      'END:VCALENDAR',
      ''
    ].join('\r\n')
  const alarm = (trigger: string) => [
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Reminder',
    trigger,
    'END:VALARM'
  ]
  // what a browser shows for an instant: local wall-clock time, like Task.due
  const local = (iso: string) => {
    const d = new Date(iso)
    const p = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
  }

  it('has no reminder unless one is set', () => {
    expect(parseTask('/t.ics', todo()).reminder).toBe('')
  })
  it('reads an absolute trigger as local time', () => {
    const raw = todo(...alarm('TRIGGER;VALUE=DATE-TIME:20261224T080000Z'))
    expect(parseTask('/t.ics', raw).reminder).toBe(local('2026-12-24T08:00:00Z'))
  })
  it('reads a trigger relative to the due date, as set by other clients', () => {
    const raw = todo('DUE:20261224T090000', ...alarm('TRIGGER;RELATED=END:-PT10M'))
    expect(parseTask('/t.ics', raw).reminder).toBe('2026-12-24T08:50')
    const day = todo('DUE;VALUE=DATE:20261224', ...alarm('TRIGGER:-P1D'))
    expect(parseTask('/t.ics', day).reminder).toBe('2026-12-23T00:00')
  })
  it('does not take the alarm text for the notes', () => {
    const raw = todo(...alarm('TRIGGER;VALUE=DATE-TIME:20261224T080000Z'))
    expect(parseTask('/t.ics', raw).description).toBe('')
  })
  it('keeps the alarm text when the notes are edited', () => {
    const raw = todo('DESCRIPTION:old', ...alarm('TRIGGER;VALUE=DATE-TIME:20261224T080000Z'))
    const out = setFields(raw, { description: 'new' })
    expect(out).toContain('DESCRIPTION:Reminder')
    expect(parseTask('/t.ics', out).description).toBe('new')
  })

  it('writes one alarm with a UTC trigger and reads it back', () => {
    const out = setReminder(todo(), '2026-12-24T08:00')
    expect(out.match(/BEGIN:VALARM/g)).toHaveLength(1)
    expect(out).toMatch(/TRIGGER;VALUE=DATE-TIME:\d{8}T\d{6}Z/)
    expect(out).toContain('ACTION:DISPLAY')
    expect(parseTask('/t.ics', out).reminder).toBe('2026-12-24T08:00')
  })
  it('replaces an earlier reminder and removes it again', () => {
    const once = setReminder(todo(...alarm('TRIGGER:-PT1H')), '2026-12-24T08:00')
    expect(once.match(/BEGIN:VALARM/g)).toHaveLength(1)
    const none = setReminder(once, '')
    expect(none).not.toContain('VALARM')
    expect(parseTask('/t.ics', none).reminder).toBe('')
  })
  it('leaves a task without a reminder as it was when none is asked for', () => {
    const raw = todo('PRIORITY:1')
    expect(setReminder(raw, '')).toBe(raw.replace(/\r?\n/g, '\r\n'))
  })
  it('moves the reminder along when a repeating task is rescheduled', () => {
    const raw = setReminder(todo('DUE:20261224T090000', 'RRULE:FREQ=DAILY'), '2026-12-24T08:00')
    const { raw: next, rescheduled } = complete(raw, new Date('2026-12-24T12:00:00'))
    expect(rescheduled).toBe(true)
    const t = parseTask('/t.ics', next)
    expect(t.due).toBe('2026-12-25T09:00')
    expect(t.reminder).toBe('2026-12-25T08:00')
  })
})

describe('a task saved by Thunderbird, with a time zone block', () => {
  const zone =
    'BEGIN:VTIMEZONE\r\nTZID:Europe/Amsterdam\r\n' +
    'BEGIN:DAYLIGHT\r\nDTSTART:19700329T020000\r\nRRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=3\r\nEND:DAYLIGHT\r\n' +
    'BEGIN:STANDARD\r\nDTSTART:19701025T030000\r\nRRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10\r\nEND:STANDARD\r\n' +
    'END:VTIMEZONE\r\n'
  const task = (rule = '') =>
    `BEGIN:VCALENDAR\r\n${zone}BEGIN:VTODO\r\nUID:z1\r\nSUMMARY:Review\r\n${rule}DUE;TZID=Europe/Amsterdam:20261227T200000\r\nEND:VTODO\r\nEND:VCALENDAR\r\n`
  const now = new Date('2026-12-27T21:00:00')

  it('does not take the clock-change rule for a repeat, and closes when completed', () => {
    expect(parseTask('', task()).rrule).toBe('')
    expect(complete(task(), now).rescheduled).toBe(false)
  })
  it('sets and removes the repeat without touching the time zone', () => {
    const weekly = setFields(task(), { rrule: 'FREQ=WEEKLY' })
    expect(weekly).toContain(zone)
    expect(parseTask('', weekly).rrule).toBe('FREQ=WEEKLY')
    expect(parseTask('', complete(weekly, now).raw).due).toBe('2027-01-03T20:00')
    const never = setFields(task('RRULE:FREQ=DAILY\r\n'), { rrule: '' })
    expect(never).toContain(zone)
    expect(parseTask('', never).rrule).toBe('')
  })
})

describe('push subscriptions', () => {
  const answer = (subs: unknown[]) =>
    pushBody(subs)
      .replace('<d:propertyupdate', '<d:multistatus')
      .replace(
        /<d:set>(.*)<\/d:set><\/d:propertyupdate>/,
        '<d:response>$1</d:response></d:multistatus>'
      )

  it('adds a device, replaces the same one and keeps the others', () => {
    const stored = answer([{ endpoint: 'a' }, { endpoint: 'b', keys: 1 }])
    expect(addSubscription(stored, { endpoint: 'b' })).toEqual([
      { endpoint: 'a' },
      { endpoint: 'b' }
    ])
  })

  it('starts a list when nothing is stored', () => {
    expect(addSubscription('<d:multistatus xmlns:d="DAV:"/>', { endpoint: 'a' })).toEqual([
      { endpoint: 'a' }
    ])
  })
})

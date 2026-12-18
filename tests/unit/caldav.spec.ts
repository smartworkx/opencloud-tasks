import {
  reorder,
  reorderProjects,
  projectOrderBody,
  projectClosedBody,
  setDue,
  setFields,
  setOrder,
  nest,
  newTaskIcs,
  parseTask,
  parseTasks,
  parseProjects,
  setDone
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

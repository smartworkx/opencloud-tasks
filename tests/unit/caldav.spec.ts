import { nest, newTaskIcs, parseTask, parseTasks, parseProjects, setDone } from '../../src/caldav'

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
    ).toEqual([{ href: '/caldav/u/todo/', name: 'Inbox' }])
    expect(
      parseTasks(
        ms(
          `<response><href>/a.ics</href><propstat><prop><c:calendar-data>${ics('')}</c:calendar-data></prop></propstat></response>`
        )
      )
    ).toHaveLength(1)
  })
})

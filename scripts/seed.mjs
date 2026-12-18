// Resets the local admin calendar to a known set of tasks (used by `pnpm seed` and the e2e setup).
const base = process.env.OC_URL ?? 'https://localhost:9200'
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0' // local self-signed certificate
const auth = 'Basic ' + Buffer.from('admin:admin').toString('base64')
const dav = (method, path, body, headers = {}) =>
  fetch(base + path, { method, body, headers: { Authorization: auth, ...headers } })

const ics = (uid, summary, extra = []) =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//seed//EN',
    'BEGIN:VTODO',
    `UID:${uid}`,
    'DTSTAMP:20261218T100000Z',
    `SUMMARY:${summary}`,
    'STATUS:NEEDS-ACTION',
    ...extra,
    'END:VTODO',
    'END:VCALENDAR',
    ''
  ].join('\r\n')

export const TASKS = [
  ics('seed-1', 'Buy groceries', ['X-APPLE-SORT-ORDER:1', 'PRIORITY:1', 'DUE;VALUE=DATE:20261224']),
  ics('seed-2', 'Milk', ['X-APPLE-SORT-ORDER:2', 'RELATED-TO;RELTYPE=PARENT:seed-1']),
  ics('seed-3', 'Bread', ['X-APPLE-SORT-ORDER:3', 'RELATED-TO;RELTYPE=PARENT:seed-1']),
  ics('seed-4', 'Call the plumber', ['X-APPLE-SORT-ORDER:4', 'PRIORITY:5']),
  ics('seed-5', 'Plan holiday', [
    'X-APPLE-SORT-ORDER:5',
    'DUE;TZID=Europe/Amsterdam:20270301T093000'
  ])
]

export async function seed() {
  const home = (
    await (
      await dav('PROPFIND', '/caldav/', '<propfind xmlns="DAV:"><prop/></propfind>', { Depth: '1' })
    ).text()
  ).match(/<[^>]*href>(\/caldav\/[^/<]+\/)</)[1]
  const cal = `${home}def-calendar/`
  const list = await (
    await dav('PROPFIND', cal, '<propfind xmlns="DAV:"><prop/></propfind>', { Depth: '1' })
  ).text()
  for (const [, href] of list.matchAll(/<[^>]*href>([^<]*\.ics)</g)) await dav('DELETE', href)
  for (const [i, body] of TASKS.entries()) {
    const res = await dav('PUT', `${cal}seed-${i + 1}.ics`, body, {
      'Content-Type': 'text/calendar'
    })
    if (res.status !== 201) throw new Error(`seed PUT ${i + 1} failed: ${res.status}`)
  }
}

if (import.meta.url === `file://${process.argv[1]}`)
  seed().then(() => console.log('seeded', TASKS.length, 'tasks'))

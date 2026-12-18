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

// in the Errands project: far-future dates so the tests do not depend on today
export const ERRANDS = [
  ics('seed-e1', 'Pay rent', [
    'X-APPLE-SORT-ORDER:1',
    'DUE;VALUE=DATE:20990115',
    'RRULE:FREQ=MONTHLY'
  ]),
  ics('seed-e2', 'Renew passport', ['X-APPLE-SORT-ORDER:2', 'DUE;VALUE=DATE:20200101']),
  ics('seed-e3', 'Book far future trip', ['X-APPLE-SORT-ORDER:3', 'DUE;VALUE=DATE:20990601'])
]

export async function seed() {
  const home = (
    await (
      await dav('PROPFIND', '/caldav/', '<propfind xmlns="DAV:"><prop/></propfind>', { Depth: '1' })
    ).text()
  ).match(/<[^>]*href>(\/caldav\/[^/<]+\/)</)[1]
  const cal = `${home}def-calendar/`
  await dav(
    'PROPPATCH',
    home,
    '<propertyupdate xmlns="DAV:" xmlns:t="urn:opencloud-tasks"><remove><prop><t:settings/></prop></remove></propertyupdate>',
    { 'Content-Type': 'application/xml' }
  )
  // projects created by earlier test runs
  const homeList = await (
    await dav('PROPFIND', home, '<propfind xmlns="DAV:"><prop/></propfind>', { Depth: '1' })
  ).text()
  for (const [, href] of homeList.matchAll(/<[^>]*href>(\/caldav\/[^/<]+\/[^/<]+\/)</g))
    if (!/\/(def-calendar|errands)\/$/.test(href)) await dav('DELETE', href)
  // a second project (409/405 when it exists), and both in a known order for the project drag test
  await dav(
    'MKCOL',
    `${home}errands/`,
    '<mkcol xmlns="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><set><prop><resourcetype><collection/><c:calendar/></resourcetype><displayname>Errands</displayname><c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set></prop></set></mkcol>',
    { 'Content-Type': 'application/xml' }
  )
  for (const [path, order] of [
    [cal, 1],
    [`${home}errands/`, 2]
  ]) {
    await dav(
      'PROPPATCH',
      path,
      `<propertyupdate xmlns="DAV:" xmlns:a="http://apple.com/ns/ical/" xmlns:t="urn:opencloud-tasks"><set><prop><a:calendar-order>${order}</a:calendar-order><t:closed>false</t:closed></prop></set></propertyupdate>`,
      { 'Content-Type': 'application/xml' }
    )
  }
  const list = await (
    await dav('PROPFIND', cal, '<propfind xmlns="DAV:"><prop/></propfind>', { Depth: '1' })
  ).text()
  for (const [, href] of list.matchAll(/<[^>]*href>([^<]*\.ics)</g)) await dav('DELETE', href)
  const errands = `${home}errands/`
  const eList = await (
    await dav('PROPFIND', errands, '<propfind xmlns="DAV:"><prop/></propfind>', { Depth: '1' })
  ).text()
  for (const [, href] of eList.matchAll(/<[^>]*href>([^<]*\.ics)</g)) await dav('DELETE', href)
  for (const [i, body] of ERRANDS.entries()) {
    const res = await dav('PUT', `${errands}seed-e${i + 1}.ics`, body, {
      'Content-Type': 'text/calendar'
    })
    if (res.status !== 201) throw new Error(`seed errands PUT ${i + 1} failed: ${res.status}`)
  }
  for (const [i, body] of TASKS.entries()) {
    const res = await dav('PUT', `${cal}seed-${i + 1}.ics`, body, {
      'Content-Type': 'text/calendar'
    })
    if (res.status !== 201) throw new Error(`seed PUT ${i + 1} failed: ${res.status}`)
  }
}

if (import.meta.url === `file://${process.argv[1]}`)
  seed().then(() => console.log('seeded', TASKS.length, 'tasks'))

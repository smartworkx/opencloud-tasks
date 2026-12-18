export interface Project {
  href: string
  name: string
  order: number // Apple calendar-order, 0 when unset
  closed: boolean // custom property, no CalDAV standard for archiving a collection
}

export interface Task {
  href: string
  uid: string
  summary: string
  description: string
  due: string // ISO date or datetime as stored, '' when none
  priority: number // iCal: 1 high ... 9 low, 0 none
  completed: boolean
  parent: string // parent uid, '' for top level
  order: number
  raw: string // kept so edits do not drop properties we do not know (RRULE, X-*)
}

const unfold = (ics: string) => ics.replace(/\r?\n[ \t]/g, '')
const unescape = (s: string) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1')
const escape = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')

function prop(ics: string, name: string): string {
  const m = unfold(ics).match(new RegExp(`^${name}(?:;[^:\\r\\n]*)?:(.*)$`, 'mi'))
  return m ? m[1].trim() : ''
}

function isoDue(v: string): string {
  const m = v.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d))?/)
  if (!m) return ''
  return m[4] ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}` : `${m[1]}-${m[2]}-${m[3]}`
}

export function parseTask(href: string, raw: string): Task {
  return {
    href,
    raw,
    uid: prop(raw, 'UID'),
    summary: unescape(prop(raw, 'SUMMARY')),
    description: unescape(prop(raw, 'DESCRIPTION')),
    due: isoDue(prop(raw, 'DUE')),
    priority: Number(prop(raw, 'PRIORITY')) || 0,
    completed: /^(COMPLETED|CANCELLED)$/i.test(prop(raw, 'STATUS')),
    parent: prop(raw, 'RELATED-TO'),
    order: Number(prop(raw, 'X-APPLE-SORT-ORDER')) || 0
  }
}

// shortcut: match by local name, ignoring XML namespaces (happy-dom resolves prefixed ones wrongly), fine while Radicale is the only server
const local = (e: Element) => e.tagName.split(':').pop()
const all = (el: Element | Document, name: string) =>
  Array.from(el.getElementsByTagName('*')).filter((e) => local(e) === name)
const responses = (xml: string) =>
  all(new DOMParser().parseFromString(xml, 'application/xml'), 'response')
const text = (el: Element, tag: string) => all(el, tag)[0]?.textContent ?? ''

export function parseProjects(xml: string): Project[] {
  return responses(xml)
    .filter((r) => all(r, 'calendar').length)
    .map((r) => ({
      href: text(r, 'href'),
      name: text(r, 'displayname'),
      order: Number(text(r, 'calendar-order')) || 0,
      closed: text(r, 'closed').trim() === 'true'
    }))
    .sort((a, b) => a.order - b.order)
}

export function parseTasks(xml: string): Task[] {
  return responses(xml)
    .map((r) => parseTask(text(r, 'href'), text(r, 'calendar-data')))
    .filter((t) => t.uid)
}

/** Open tasks first, subtasks directly under their parent, otherwise Todoist/My-order. */
export function nest(tasks: Task[]): { task: Task; depth: number }[] {
  const byOrder = (a: Task, b: Task) => a.order - b.order
  const uids = new Set(tasks.map((t) => t.uid))
  const children = (uid: string) => tasks.filter((t) => t.parent === uid).sort(byOrder)
  const roots = tasks.filter((t) => !t.parent || !uids.has(t.parent)).sort(byOrder)
  const out: { task: Task; depth: number }[] = []
  const walk = (t: Task, depth: number) => {
    out.push({ task: t, depth })
    children(t.uid).forEach((c) => walk(c, depth + 1))
  }
  roots.forEach((t) => walk(t, 0))
  return out
}

const stamp = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')

export function newTaskIcs(uid: string, summary: string, order: number, now = new Date()): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//opencloud-tasks//EN',
    'BEGIN:VTODO',
    `UID:${uid}`,
    `DTSTAMP:${stamp(now)}`,
    `CREATED:${stamp(now)}`,
    `SUMMARY:${escape(summary)}`,
    `X-APPLE-SORT-ORDER:${order}`,
    'STATUS:NEEDS-ACTION',
    'END:VTODO',
    'END:VCALENDAR',
    ''
  ].join('\r\n')
}

/** Mark done / not done without touching any other property. */
export function setDone(raw: string, done: boolean, now = new Date()): string {
  const lines = unfold(raw)
    .split(/\r?\n/)
    .filter((l) => l && !/^(STATUS|COMPLETED|PERCENT-COMPLETE)[:;]/i.test(l))
  const i = lines.findIndex((l) => /^END:VTODO/i.test(l))
  const add = done ? ['STATUS:COMPLETED', `COMPLETED:${stamp(now)}`] : ['STATUS:NEEDS-ACTION']
  lines.splice(i, 0, ...add)
  return lines.join('\r\n') + '\r\n'
}

/** `due` is `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM` like Task.due; '' removes the due date. */
export function setDue(raw: string, due: string, tz: string): string {
  const lines = unfold(raw)
    .split(/\r?\n/)
    .filter((l) => l && !/^DUE[:;]/i.test(l))
  if (due) {
    const [date, time] = due.split('T')
    const ymd = date.replace(/-/g, '')
    lines.splice(
      lines.findIndex((l) => /^END:VTODO/i.test(l)),
      0,
      time ? `DUE;TZID=${tz}:${ymd}T${time.replace(':', '')}00` : `DUE;VALUE=DATE:${ymd}`
    )
  }
  return lines.join('\r\n') + '\r\n'
}

/** Change title, notes and/or priority (0 = none); fields left undefined and unknown properties stay. */
export function setFields(
  raw: string,
  f: { summary?: string; description?: string; priority?: number }
): string {
  const set: Record<string, string> = {}
  if (f.summary !== undefined) set.SUMMARY = escape(f.summary)
  if (f.description !== undefined) set.DESCRIPTION = escape(f.description)
  if (f.priority !== undefined) set.PRIORITY = f.priority ? String(f.priority) : ''
  const lines = unfold(raw)
    .split(/\r?\n/)
    .filter((l) => l && !Object.keys(set).some((k) => new RegExp(`^${k}[:;]`, 'i').test(l)))
  const end = lines.findIndex((l) => /^END:VTODO/i.test(l))
  lines.splice(
    end,
    0,
    ...Object.entries(set)
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}:${v}`)
  )
  return lines.join('\r\n') + '\r\n'
}

export function setOrder(raw: string, order: number): string {
  const lines = unfold(raw)
    .split(/\r?\n/)
    .filter((l) => l && !/^X-APPLE-SORT-ORDER[:;]/i.test(l))
  lines.splice(
    lines.findIndex((l) => /^END:VTODO/i.test(l)),
    0,
    `X-APPLE-SORT-ORDER:${order}`
  )
  return lines.join('\r\n') + '\r\n'
}

/**
 * Move `uid` before (or after) `targetUid` among tasks with the same parent.
 * Returns only the tasks whose sort order changed, with their new order.
 */
export function reorder(
  tasks: Task[],
  uid: string,
  targetUid: string,
  after = false
): { task: Task; order: number }[] {
  const uids = new Set(tasks.map((t) => t.uid))
  const parentOf = (t: Task) => (t.parent && uids.has(t.parent) ? t.parent : '')
  const moved = tasks.find((t) => t.uid === uid)
  const target = tasks.find((t) => t.uid === targetUid)
  if (!moved || !target || uid === targetUid || parentOf(moved) !== parentOf(target)) return []
  const siblings = tasks
    .filter((t) => parentOf(t) === parentOf(moved))
    .sort((a, b) => a.order - b.order)
  return place(siblings, moved, targetUid, after, (t) => t.uid).map(({ item, order }) => ({
    task: item,
    order
  }))
}

/** Move `id` before/after `targetId` in `items`; returns only the items whose order changed. */
function place<T extends { order: number }>(
  items: T[],
  moved: T,
  targetId: string,
  after: boolean,
  idOf: (t: T) => string
): { item: T; order: number }[] {
  const list = items.filter((t) => t !== moved)
  list.splice(list.findIndex((t) => idOf(t) === targetId) + (after ? 1 : 0), 0, moved)
  // reuse the existing order values so other clients' numbering stays in range;
  // shortcut: items without distinct values get 1..n, which can interleave oddly with other groups
  const values = [...new Set(items.map((t) => t.order))].sort((a, b) => a - b)
  const pool = values.length === items.length && values[0] > 0 ? values : items.map((_, i) => i + 1)
  return list.flatMap((item, i) => (item.order === pool[i] ? [] : [{ item, order: pool[i] }]))
}

export function reorderProjects(
  projects: Project[],
  href: string,
  targetHref: string,
  after = false
): { project: Project; order: number }[] {
  const moved = projects.find((p) => p.href === href)
  if (!moved || href === targetHref || !projects.some((p) => p.href === targetHref)) return []
  const sorted = [...projects].sort((a, b) => a.order - b.order)
  return place(sorted, moved, targetHref, after, (p) => p.href).map(({ item, order }) => ({
    project: item,
    order
  }))
}

// WebDAV allows any client to store its own property on a collection (RFC 4918, dead properties)
export const projectClosedBody = (closed: boolean) =>
  '<d:propertyupdate xmlns:d="DAV:" xmlns:t="urn:opencloud-tasks"><d:set><d:prop>' +
  `<t:closed>${closed}</t:closed></d:prop></d:set></d:propertyupdate>`

export const projectOrderBody = (order: number) =>
  '<d:propertyupdate xmlns:d="DAV:" xmlns:a="http://apple.com/ns/ical/"><d:set><d:prop>' +
  `<a:calendar-order>${order}</a:calendar-order></d:prop></d:set></d:propertyupdate>`

export const PROPFIND_PROJECTS =
  '<propfind xmlns="DAV:" xmlns:a="http://apple.com/ns/ical/" xmlns:t="urn:opencloud-tasks"><prop><displayname/><resourcetype/><a:calendar-order/><t:closed/></prop></propfind>'
export const REPORT_TASKS =
  '<c:calendar-query xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:d="DAV:"><d:prop><c:calendar-data/></d:prop>' +
  '<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VTODO"/></c:comp-filter></c:filter></c:calendar-query>'

/** First collection below `self` in a PROPFIND Depth:1 answer (the user's calendar home). */
export function homeHref(xml: string, self: string): string {
  return (
    responses(xml)
      .map((r) => text(r, 'href'))
      .find((h) => h !== self) ?? ''
  )
}

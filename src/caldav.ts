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
  labels: string[] // CATEGORIES; the import stores Todoist sections here too
  rrule: string // RRULE value, '' when the task does not repeat
  order: number
  reminder: string // optional: when to alert, local YYYY-MM-DDTHH:MM, '' for none
  raw: string // kept so edits do not drop properties we do not know (RRULE, X-*)
}

const unfold = (ics: string) => ics.replace(/\r?\n[ \t]/g, '')
const unescape = (s: string) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1')
const escape = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')

// alarm blocks have their own DESCRIPTION and TRIGGER lines, and time zone blocks (Thunderbird adds one) their own
// RRULE; those are not the task's
const ownLines = (ics: string) =>
  unfold(ics).replace(/BEGIN:(VALARM|VTIMEZONE)[\s\S]*?END:\1\r?\n?/gi, '')

function prop(ics: string, name: string): string {
  const m = ownLines(ics).match(new RegExp(`^${name}(?:;[^:\\r\\n]*)?:(.*)$`, 'mi'))
  return m ? m[1].trim() : ''
}

function isoDue(v: string): string {
  const m = v.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d))?/)
  if (!m) return ''
  return m[4] ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}` : `${m[1]}-${m[2]}-${m[3]}`
}

// only PARENT relations count (RELTYPE defaults to PARENT); a SIBLING or CHILD line is not the parent
function parentOf(raw: string): string {
  const m = ownLines(raw).match(/^RELATED-TO(?:;RELTYPE=PARENT)?:(.*)$/im)
  return m ? m[1].trim() : ''
}

// wall-clock arithmetic: a local 'YYYY-MM-DD[THH:MM]' as milliseconds, ignoring time zones and DST
const wall = (s: string) => {
  const [d, t = '00:00'] = s.split('T')
  const [y, m, day] = d.split('-').map(Number)
  const [h, mi] = t.split(':').map(Number)
  return Date.UTC(y, m - 1, day, h, mi)
}
const fromWall = (ms: number) => new Date(ms).toISOString().slice(0, 16)
const pad = (n: number) => String(n).padStart(2, '0')
const localOf = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`

/** The current moment as a local `YYYY-MM-DDTHH:MM`, where a new reminder starts. */
export const nowLocal = () => localOf(new Date())

/** The first alarm's trigger as a local time; a trigger relative to the due date is worked out from it. */
function reminderOf(raw: string, due: string): string {
  const alarm = unfold(raw).match(/BEGIN:VALARM[\s\S]*?END:VALARM/i)
  const t = alarm?.[0].match(/^TRIGGER((?:;[^:\r\n]*)?):(.*)$/im)
  if (!t) return ''
  const value = t[2].trim()
  if (/VALUE=DATE-TIME/i.test(t[1])) {
    const m = value.match(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/)
    return m ? localOf(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]))) : ''
  }
  const d = value.match(/^([-+]?)P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i)
  if (!d || !due) return ''
  const seconds =
    ((+d[2] || 0) * 7 + (+d[3] || 0)) * 86400 +
    (+d[4] || 0) * 3600 +
    (+d[5] || 0) * 60 +
    (+d[6] || 0)
  return fromWall(wall(due) + seconds * 1000 * (d[1] === '-' ? -1 : 1))
}

export function parseTask(href: string, raw: string): Task {
  const due = isoDue(prop(raw, 'DUE'))
  return {
    href,
    raw,
    uid: prop(raw, 'UID'),
    summary: unescape(prop(raw, 'SUMMARY')),
    description: unescape(prop(raw, 'DESCRIPTION')),
    due,
    reminder: reminderOf(raw, due),
    priority: Number(prop(raw, 'PRIORITY')) || 0,
    completed: /^(COMPLETED|CANCELLED)$/i.test(prop(raw, 'STATUS')),
    parent: parentOf(raw),
    labels: prop(raw, 'CATEGORIES')
      .split(',')
      .map((l) => unescape(l.trim()))
      .filter(Boolean),
    rrule: prop(raw, 'RRULE'),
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

export function newTaskIcs(
  uid: string,
  summary: string,
  order: number,
  now = new Date(),
  parent = ''
): string {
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
    ...(parent ? [`RELATED-TO;RELTYPE=PARENT:${parent}`] : []),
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

/** Change title, notes, priority (0 = none) and/or repeat rule ('' = none); fields left undefined and unknown properties stay. */
export function setFields(
  raw: string,
  f: { summary?: string; description?: string; priority?: number; rrule?: string }
): string {
  const set: Record<string, string> = {}
  if (f.summary !== undefined) set.SUMMARY = escape(f.summary)
  if (f.description !== undefined) set.DESCRIPTION = escape(f.description)
  if (f.priority !== undefined) set.PRIORITY = f.priority ? String(f.priority) : ''
  if (f.rrule !== undefined) set.RRULE = f.rrule
  let nested = false
  const lines = unfold(raw)
    .split(/\r?\n/)
    .filter((l) => {
      if (/^BEGIN:(VALARM|VTIMEZONE)/i.test(l)) nested = true
      const keep = nested || !Object.keys(set).some((k) => new RegExp(`^${k}[:;]`, 'i').test(l))
      if (/^END:(VALARM|VTIMEZONE)/i.test(l)) nested = false
      return l && keep
    })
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

/**
 * Set, replace or (with '') remove the reminder: one alarm at an absolute moment, `at` is local YYYY-MM-DDTHH:MM.
 * shortcut: replaces every alarm on the task, also ones from other clients, when the reminder is changed
 */
export function setReminder(raw: string, at: string): string {
  let inAlarm = false
  const lines = unfold(raw)
    .split(/\r?\n/)
    .filter((l) => {
      if (/^BEGIN:VALARM/i.test(l)) inAlarm = true
      const keep = !inAlarm
      if (/^END:VALARM/i.test(l)) inAlarm = false
      return l && keep
    })
  if (at)
    lines.splice(
      lines.findIndex((l) => /^END:VTODO/i.test(l)),
      0,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'DESCRIPTION:Reminder',
      `TRIGGER;VALUE=DATE-TIME:${stamp(new Date(at))}`,
      'END:VALARM'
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

export const projectNameBody = (name: string) =>
  '<d:propertyupdate xmlns:d="DAV:"><d:set><d:prop>' +
  `<d:displayname>${xmlEscape(name)}</d:displayname></d:prop></d:set></d:propertyupdate>`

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

/** Set (or with '' remove) the parent task; other RELATED-TO relations stay. */
export function setParent(raw: string, parent: string): string {
  const lines = unfold(raw)
    .split(/\r?\n/)
    .filter((l) => l && !/^RELATED-TO(;RELTYPE=PARENT)?:/i.test(l))
  if (parent)
    lines.splice(
      lines.findIndex((l) => /^END:VTODO/i.test(l)),
      0,
      `RELATED-TO;RELTYPE=PARENT:${parent}`
    )
  return lines.join('\r\n') + '\r\n'
}

export function setLabels(raw: string, labels: string[]): string {
  const lines = unfold(raw)
    .split(/\r?\n/)
    .filter((l) => l && !/^CATEGORIES[:;]/i.test(l))
  if (labels.length)
    lines.splice(
      lines.findIndex((l) => /^END:VTODO/i.test(l)),
      0,
      `CATEGORIES:${labels.map(escape).join(',')}`
    )
  return lines.join('\r\n') + '\r\n'
}

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

// shortcut: DAILY/WEEKLY(BYDAY)/MONTHLY(BYMONTHDAY)/YEARLY with INTERVAL only (what the import writes), no COUNT/UNTIL/BYSETPOS
function step(date: Date, rule: Record<string, string>): Date | undefined {
  const n = Number(rule.INTERVAL) || 1
  const d = new Date(date)
  if (rule.FREQ === 'DAILY') d.setDate(d.getDate() + n)
  else if (rule.FREQ === 'WEEKLY') {
    const days = (rule.BYDAY ?? '')
      .split(',')
      .map((x) => DAYS.indexOf(x.slice(-2)))
      .filter((x) => x >= 0)
      .sort()
    const next = days.find((x) => x > d.getDay())
    if (!days.length) d.setDate(d.getDate() + 7 * n)
    else if (next !== undefined) d.setDate(d.getDate() + next - d.getDay())
    else d.setDate(d.getDate() + 7 * n - d.getDay() + days[0])
  } else if (rule.FREQ === 'MONTHLY') {
    const day = Number(rule.BYMONTHDAY) || d.getDate()
    d.setDate(1)
    // a fixed day later in the current month is the next occurrence
    if (!rule.BYMONTHDAY || day <= date.getDate()) d.setMonth(d.getMonth() + n)
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()))
  } else if (rule.FREQ === 'YEARLY') {
    const day = d.getDate()
    d.setDate(1)
    d.setFullYear(d.getFullYear() + n)
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()))
  } else return undefined
  return d
}

/** The first occurrence of `rrule` after `due` that lies after today, in `due`'s format; '' if the rule is not supported. */
export function nextDue(due: string, rrule: string, now = new Date()): string {
  const rule = Object.fromEntries(rrule.split(';').map((kv) => kv.split('=')))
  const [date, time] = due.split('T')
  let d = new Date(`${date}T00:00:00`)
  let next = step(d, rule)
  for (let i = 0; next && ymd(next) <= ymd(now) && i < 1000; i++) next = step((d = next), rule)
  return next ? ymd(next) + (time ? `T${time}` : '') : ''
}

/** Tick a task. A repeating task with a due date moves to its next date and stays open. */
export function complete(raw: string, now = new Date()): { raw: string; rescheduled: boolean } {
  const t = parseTask('', raw)
  const next = t.rrule && t.due ? nextDue(t.due, t.rrule, now) : ''
  if (!next) return { raw: setDone(raw, true), rescheduled: false }
  const out = unfold(raw)
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      const m = l.match(/^(DUE[^:]*:)(.*)$/i)
      if (!m) return l
      const [d, tm] = next.split('T')
      const z = m[2].endsWith('Z') ? 'Z' : ''
      return m[1] + d.replace(/-/g, '') + (tm ? `T${tm.replace(':', '')}00${z}` : '')
    })
  let result = out.join('\r\n') + '\r\n'
  // an absolute reminder keeps its distance to the due date; a relative one moves by itself
  if (t.reminder && /^TRIGGER;VALUE=DATE-TIME/im.test(unfold(raw)))
    result = setReminder(result, fromWall(wall(t.reminder) + wall(next) - wall(t.due)))
  return { raw: result, rescheduled: true }
}

const open = (tasks: Task[]) => tasks.filter((t) => !t.completed)

/** Overdue and due today ('today'), or due after today ('upcoming'), by date then priority. */
export function dueView(tasks: Task[], kind: 'today' | 'upcoming', now = new Date()): Task[] {
  const today = ymd(now)
  return open(tasks)
    .filter(
      (t) => t.due && (kind === 'today' ? t.due.slice(0, 10) <= today : t.due.slice(0, 10) > today)
    )
    .sort((a, b) => a.due.localeCompare(b.due) || (a.priority || 10) - (b.priority || 10))
}

export function searchTasks(tasks: Task[], q: string): Task[] {
  const needle = q.trim().toLowerCase()
  if (!needle) return []
  return open(tasks).filter((t) =>
    [t.summary, t.description, ...t.labels].some((f) => f.toLowerCase().includes(needle))
  )
}

type Pred = (t: Task) => boolean
const bucket = (p: number) => (p === 0 ? 4 : p <= 3 ? 1 : p <= 6 ? 2 : 3)

/**
 * Saved-filter language, a subset of Todoist's: today, overdue, tomorrow, no date, N days, p1-p4,
 * @label, #project, search: text, joined with & | ! and parentheses. undefined when it does not parse.
 */
export function parseFilter(
  query: string,
  ctx: { now: Date; project: (t: Task) => string }
): Pred | undefined {
  const today = ymd(ctx.now)
  const plus = (n: number) =>
    ymd(new Date(ctx.now.getFullYear(), ctx.now.getMonth(), ctx.now.getDate() + n))
  const day = (t: Task) => t.due.slice(0, 10)
  const term = (raw: string): Pred | undefined => {
    const x = raw.trim().toLowerCase()
    let m: RegExpMatchArray | null
    if (x === 'today') return (t) => day(t) === today
    if (x === 'overdue') return (t) => !!t.due && day(t) < today
    if (x === 'tomorrow') return (t) => day(t) === plus(1)
    if (x === 'no date') return (t) => !t.due
    if ((m = x.match(/^(\d+) days?$/)))
      return (t) => !!t.due && day(t) >= today && day(t) <= plus(Number(m![1]))
    if ((m = x.match(/^p([1-4])$/))) return (t) => bucket(t.priority) === Number(m![1])
    if (x.startsWith('@') && x.length > 1)
      return (t) => t.labels.some((l) => l.toLowerCase() === x.slice(1))
    if (x.startsWith('#') && x.length > 1) return (t) => ctx.project(t).toLowerCase() === x.slice(1)
    const needle = x.startsWith('search:') ? x.slice(7).trim() : ''
    if (needle)
      return (t) => [t.summary, t.description].some((f) => f.toLowerCase().includes(needle))
    return undefined
  }
  let i = 0
  const q = query
  const ws = () => {
    while (q[i] === ' ') i++
  }
  const atom = (): Pred | undefined => {
    ws()
    if (q[i] === '(') {
      i++
      const e = or()
      ws()
      if (!e || q[i] !== ')') return undefined
      i++
      return e
    }
    let j = i
    while (j < q.length && !'&|()'.includes(q[j])) j++
    const p = term(q.slice(i, j))
    i = j
    return p
  }
  const not = (): Pred | undefined => {
    ws()
    if (q[i] !== '!') return atom()
    i++
    const p = not()
    return p && ((t) => !p(t))
  }
  const and = (): Pred | undefined => {
    let l = not()
    while (l) {
      ws()
      if (q[i] !== '&') break
      i++
      const r = not()
      if (!r) return undefined
      const a = l
      l = (t) => a(t) && r(t)
    }
    return l
  }
  function or(): Pred | undefined {
    let l = and()
    while (l) {
      ws()
      if (q[i] !== '|') break
      i++
      const r = and()
      if (!r) return undefined
      const a = l
      l = (t) => a(t) || r(t)
    }
    return l
  }
  const e = or()
  ws()
  return e && i === q.length ? e : undefined
}

/** Board columns by first label (Todoist sections live in CATEGORIES), tasks without one first. */
export function boardColumns(tasks: Task[]): { name: string; tasks: Task[] }[] {
  const cols = new Map<string, Task[]>()
  for (const t of open(tasks).sort((a, b) => a.order - b.order)) {
    const k = t.labels[0] ?? ''
    cols.set(k, [...(cols.get(k) ?? []), t])
  }
  return [...cols]
    .map(([name, ts]) => ({ name, tasks: ts }))
    .sort((a, b) => (a.name === '' ? -1 : b.name === '' ? 1 : 0))
}

/** Weeks (Monday first) covering `month` (0-based), each day with the open tasks due on it. */
export function monthGrid(year: number, month: number, tasks: Task[]) {
  const offset = (new Date(year, month, 1).getDay() + 6) % 7
  const weeks = Math.ceil((offset + new Date(year, month + 1, 0).getDate()) / 7)
  const live = open(tasks)
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const day = new Date(year, month, 1 - offset + w * 7 + d)
      const date = ymd(day)
      return {
        date,
        inMonth: day.getMonth() === month,
        tasks: live.filter((t) => t.due.slice(0, 10) === date)
      }
    })
  )
}

export interface Template {
  name: string
  tasks: {
    summary: string
    description: string
    priority: number
    labels: string[]
    parent: number
  }[]
}

/** What is worth repeating: open tasks with structure, notes, priority and labels, no dates. */
export function toTemplate(name: string, tasks: Task[]): Template {
  const kept = open(tasks).sort((a, b) => a.order - b.order)
  return {
    name,
    tasks: kept.map((t) => ({
      summary: t.summary,
      description: t.description,
      priority: t.priority,
      labels: t.labels,
      parent: kept.findIndex((k) => k.uid === t.parent)
    }))
  }
}

export function fromTemplate(tpl: Template, now = new Date()): { uid: string; ics: string }[] {
  const uids = tpl.tasks.map(() => crypto.randomUUID())
  return tpl.tasks.map((t, i) => ({
    uid: uids[i],
    ics: setLabels(
      setFields(newTaskIcs(uids[i], t.summary, i + 1, now, t.parent >= 0 ? uids[t.parent] : ''), {
        description: t.description,
        priority: t.priority
      }),
      t.labels
    )
  }))
}

// Web push subscriptions, one per device, also on the calendar home; the alert sender reads them there.
export const PROPFIND_PUSH =
  '<propfind xmlns="DAV:" xmlns:t="urn:opencloud-tasks"><prop><t:push/></prop></propfind>'

/** The stored subscriptions with `sub` added or replaced; only the ten newest are kept. */
export function addSubscription(xml: string, sub: { endpoint?: string }) {
  let stored: unknown
  try {
    const r = responses(xml)[0]
    stored = r ? JSON.parse(text(r, 'push')) : []
  } catch {
    // nothing usable stored yet
  }
  const others = (Array.isArray(stored) ? stored : []).filter(
    (s) => s?.endpoint && s.endpoint !== sub.endpoint
  )
  return [...others, sub].slice(-10)
}

export const pushBody = (subs: unknown[]) =>
  '<d:propertyupdate xmlns:d="DAV:" xmlns:t="urn:opencloud-tasks"><d:set><d:prop>' +
  `<t:push>${xmlEscape(JSON.stringify(subs))}</t:push></d:prop></d:set></d:propertyupdate>`

const xmlEscape = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export interface Settings {
  filters: { name: string; query: string }[]
  templates: Template[]
}

// Saved filters and templates live in one custom property on the calendar home, so every device sees them.
export const PROPFIND_SETTINGS =
  '<propfind xmlns="DAV:" xmlns:t="urn:opencloud-tasks"><prop><t:settings/></prop></propfind>'

export const settingsBody = (s: Settings) =>
  '<d:propertyupdate xmlns:d="DAV:" xmlns:t="urn:opencloud-tasks"><d:set><d:prop>' +
  `<t:settings>${xmlEscape(JSON.stringify(s))}</t:settings></d:prop></d:set></d:propertyupdate>`

/** Whatever is stored, as far as it is usable; anything else reads as empty. */
export function parseSettings(xml: string): Settings {
  let v: { filters?: unknown; templates?: unknown } | null = null
  try {
    const r = responses(xml)[0]
    v = r ? JSON.parse(text(r, 'settings')) : null
  } catch {
    // nothing usable stored yet
  }
  const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : [])
  const obj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null
  return {
    filters: list(v?.filters)
      .filter((f) => obj(f) && typeof f.name === 'string' && typeof f.query === 'string')
      .map((f) => ({ name: (f as { name: string }).name, query: (f as { query: string }).query })),
    templates: list(v?.templates).filter(
      (t): t is Template => obj(t) && typeof t.name === 'string' && Array.isArray(t.tasks)
    )
  }
}

export const newProjectBody = (name: string, order: number) =>
  '<mkcol xmlns="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"><set><prop>' +
  '<resourcetype><collection/><c:calendar/></resourcetype>' +
  `<displayname>${xmlEscape(name)}</displayname>` +
  '<c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set>' +
  `<a:calendar-order>${order}</a:calendar-order></prop></set></mkcol>`

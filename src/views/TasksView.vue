<template>
  <main class="ext:flex ext:h-full">
    <nav ref="nav" class="ext:w-64 ext:shrink-0 ext:overflow-y-auto ext:p-4">
      <input
        v-model="query"
        type="search"
        class="ext:mb-2 ext:w-full ext:rounded ext:border ext:px-2 ext:py-1"
        :placeholder="$gettext('Search tasks')"
        @input="onSearch"
      />
      <div class="ext:mb-4 ext:flex ext:flex-col">
        <button
          v-for="v in ['today', 'upcoming'] as const"
          :key="v"
          class="ext:rounded ext:px-2 ext:py-1 ext:text-left"
          :class="{ 'ext:font-semibold': view === v }"
          @click="showView(v)"
        >
          {{ v === 'today' ? $gettext('Today') : $gettext('Upcoming') }}
        </button>
      </div>
      <h2 class="ext:mb-2 ext:text-lg ext:font-semibold">{{ $gettext('Projects') }}</h2>
      <ul>
        <li
          v-for="p in visibleProjects"
          :key="p.href"
          class="ext:flex ext:items-center"
          :class="{
            'ext:border-t-2 ext:border-t-blue-500': over?.uid === p.href && !over.after,
            'ext:border-b-2 ext:border-b-blue-500': over?.uid === p.href && over.after
          }"
          :data-href="p.href"
        >
          <span
            class="drag-handle ext:cursor-grab ext:select-none ext:px-1 ext:opacity-60"
            style="touch-action: none"
            :aria-label="$gettext('Drag to reorder')"
            @pointerdown.prevent="startDrag(p.href, 'project')"
            >⠿</span
          >
          <button
            class="ext:flex-1 ext:rounded ext:px-2 ext:py-1 ext:text-left"
            :class="{ 'ext:font-semibold': view === 'project' && p.href === current?.href }"
            @click="select(p)"
          >
            {{ p.name }}
          </button>
        </li>
      </ul>
      <label class="ext:mt-4 ext:flex ext:items-center ext:gap-2 ext:text-sm">
        <input v-model="showClosed" type="checkbox" />
        {{ $gettext('Show closed projects') }}
      </label>
    </nav>
    <section ref="scroller" class="ext:flex-1 ext:overflow-y-auto ext:p-4">
      <div class="ext:mb-2 ext:flex ext:items-center ext:gap-4">
        <h1 class="ext:text-2xl ext:font-semibold">{{ title }}</h1>
        <button
          v-if="current && view === 'project'"
          class="ext:rounded ext:border ext:px-2 ext:py-0.5 ext:text-sm"
          @click="setClosed(current, !current.closed)"
        >
          {{ current.closed ? $gettext('Reopen project') : $gettext('Close project') }}
        </button>
      </div>
      <label
        v-if="view === 'project'"
        class="ext:mb-4 ext:flex ext:items-center ext:gap-2 ext:text-sm"
      >
        <input v-model="showCompleted" type="checkbox" />
        {{ $gettext('Show completed') }}
      </label>
      <p v-if="error" class="ext:mb-2 ext:text-red-600">{{ error }}</p>
      <form v-if="view === 'project'" class="ext:mb-4" @submit.prevent="add">
        <input
          v-model="newTitle"
          class="ext:w-full ext:rounded ext:border ext:px-2 ext:py-1"
          :placeholder="$gettext('Add task')"
        />
      </form>
      <ul>
        <li
          v-for="{ task, depth } in rows"
          :key="task.uid"
          class="ext:flex ext:items-center ext:gap-2 ext:py-1"
          :style="{ paddingLeft: depth * 1.5 + 'rem' }"
          :class="{
            'ext:border-t-2 ext:border-t-blue-500': over?.uid === task.uid && !over.after,
            'ext:border-b-2 ext:border-b-blue-500': over?.uid === task.uid && over.after
          }"
          :data-uid="task.uid"
        >
          <span
            v-if="view === 'project'"
            class="drag-handle ext:cursor-grab ext:select-none ext:px-2 ext:text-lg ext:opacity-60"
            style="touch-action: none"
            :aria-label="$gettext('Drag to reorder')"
            @pointerdown.prevent="startDrag(task.uid, 'task')"
            >⠿</span
          >
          <input type="checkbox" :checked="task.completed" @change="toggle(task, $event)" />
          <span
            :class="{ 'ext:line-through ext:opacity-60': task.completed }"
            :style="{ color: priorityColor(task.priority) }"
            >{{ task.summary }}</span
          >
          <span v-for="l in task.labels" :key="l" class="ext:text-sm ext:opacity-70">#{{ l }}</span>
          <span v-if="view !== 'project'" class="ext:text-sm ext:opacity-50">{{
            projectName(task)
          }}</span>
          <template v-if="editing === task.uid">
            <input
              type="date"
              :aria-label="$gettext('Due date')"
              :value="task.due.slice(0, 10)"
              @change="saveDue(task, inputValue($event), task.due.slice(11, 16))"
            />
            <input
              v-if="task.due"
              type="time"
              :aria-label="$gettext('Due time')"
              :value="task.due.slice(11, 16)"
              @change="saveDue(task, task.due.slice(0, 10), inputValue($event))"
            />
            <button v-if="task.due" class="ext:text-sm" @click="saveDue(task, '', '')">
              {{ $gettext('Clear date') }}
            </button>
            <button class="ext:text-sm" @click="editing = undefined">{{ $gettext('Done') }}</button>
          </template>
          <button v-else class="ext:text-sm ext:opacity-70" @click="editing = task.uid">
            {{ task.due ? task.due.replace('T', ' ') : $gettext('Set date') }}
          </button>
          <button class="ext:text-sm ext:opacity-70" @click="openEditor(task)">
            {{ $gettext('Edit') }}
          </button>
          <form
            v-if="editor?.uid === task.uid"
            class="ext:flex ext:w-full ext:flex-col ext:gap-2 ext:py-2"
            @submit.prevent="saveEditor(task)"
          >
            <label
              >{{ $gettext('Title') }}
              <input v-model="editor.summary" class="ext:w-full ext:border" required />
            </label>
            <label
              >{{ $gettext('Notes') }}
              <textarea v-model="editor.description" class="ext:w-full ext:border" rows="3" />
            </label>
            <label
              >{{ $gettext('Priority') }}
              <select v-model.number="editor.priority">
                <option :value="1">{{ $gettext('P1 urgent') }}</option>
                <option :value="5">{{ $gettext('P2 high') }}</option>
                <option :value="9">{{ $gettext('P3 medium') }}</option>
                <option :value="0">{{ $gettext('P4 none') }}</option>
              </select>
            </label>
            <label
              >{{ $gettext('Labels') }}
              <input v-model="editor.labels" class="ext:w-full ext:border" />
            </label>
            <label
              >{{ $gettext('Parent') }}
              <select v-model="editor.parent">
                <option value="">{{ $gettext('No parent') }}</option>
                <option v-for="c in parentChoices(task)" :key="c.uid" :value="c.uid">
                  {{ c.summary }}
                </option>
              </select>
            </label>
            <label
              >{{ $gettext('Project') }}
              <select v-model="editor.project">
                <option
                  v-for="p in projects.filter((x) => !x.closed)"
                  :key="p.href"
                  :value="p.href"
                >
                  {{ p.name }}
                </option>
              </select>
            </label>
            <div class="ext:flex ext:gap-2">
              <input
                v-model="editor.subtask"
                class="ext:flex-1 ext:border"
                :aria-label="$gettext('New subtask')"
              />
              <button type="button" @click="addSubtask(task)">{{ $gettext('Add subtask') }}</button>
            </div>
            <div class="ext:flex ext:gap-2">
              <button type="submit">{{ $gettext('Save') }}</button>
              <button type="button" @click="editor = undefined">{{ $gettext('Cancel') }}</button>
              <button type="button" @click="remove(task)">{{ $gettext('Delete') }}</button>
            </div>
          </form>
        </li>
      </ul>
    </section>
  </main>
</template>

<script lang="ts" setup>
import { computed, onMounted, ref } from 'vue'
import { useAuthService, useMessages, useRequest, useRouter } from '@opencloud-eu/web-pkg'
import { useGettext } from 'vue3-gettext'
import {
  PROPFIND_PROJECTS,
  REPORT_TASKS,
  complete,
  dueView,
  homeHref,
  nest,
  newTaskIcs,
  parseProjects,
  parseTasks,
  projectClosedBody,
  projectOrderBody,
  reorder,
  reorderProjects,
  searchTasks,
  setDone,
  setDue,
  setFields,
  setLabels,
  setOrder,
  setParent,
  type Project,
  type Task
} from '../caldav'

const { makeRequest: send } = useRequest()
const authService = useAuthService()
const { showMessage } = useMessages()
const { $gettext } = useGettext()
const showCompleted = ref(false)
const showClosed = ref(false)
const editing = ref<string>()
const editor = ref<{
  uid: string
  summary: string
  description: string
  priority: number
  labels: string
  parent: string
  project: string
  subtask: string
}>()
const view = ref<'project' | 'today' | 'upcoming' | 'search'>('project')
const query = ref('')
const allTasks = ref<Task[]>([])
const dirOf = (href: string) => href.replace(/[^/]+$/, '')
const inputValue = (e: Event) => (e.target as HTMLInputElement).value
const router = useRouter()

// On a 401 let OpenCloud renew the login (it logs the user out only if that fails), then retry once.
// makeRequest mutates its config and keeps the old Authorization header, so every call gets a fresh copy.
type Args = Parameters<typeof send>
async function makeRequest(method: Args[0], url: Args[1], config: NonNullable<Args[2]> = {}) {
  const call = () => send(method, url, { ...config, headers: { ...config.headers } })
  try {
    return await call()
  } catch (e) {
    const status = (e as { response?: { status?: number } }).response?.status
    if (status !== 401 || !(await authService.handleAuthError(router.currentRoute.value, e)))
      throw e
    return call()
  }
}
// shortcut: same-origin /caldav/ (OpenCloud proxies it to Radicale), no subpath installs
const origin = window.location.origin
const base = `${origin}/caldav/`
let home = '' // the user's calendar home, set on mount
const xml = { 'Content-Type': 'application/xml' }

const projects = ref<Project[]>([])
const current = ref<Project>()
const tasks = ref<Task[]>([])
const newTitle = ref('')
const error = ref('')
const dragUid = ref<string>()
const over = ref<{ uid: string; after: boolean }>()

const scroller = ref<HTMLElement>()
const nav = ref<HTMLElement>()

// Pointer events (not HTML5 drag and drop) so the handle works with a finger as well as a mouse.
function startDrag(id: string, kind: 'task' | 'project') {
  dragUid.value = id
  const key = kind === 'task' ? 'uid' : 'href'
  const move = (ev: PointerEvent) => {
    const el = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null
    const row = el?.closest<HTMLElement>(`[data-${key}]`)
    if (row) {
      const r = row.getBoundingClientRect()
      over.value = { uid: row.dataset[key]!, after: ev.clientY > r.top + r.height / 2 }
    }
    const area = (kind === 'task' ? scroller.value : nav.value) as HTMLElement | undefined
    const box = area?.getBoundingClientRect()
    if (box && ev.clientY < box.top + 50) area!.scrollBy(0, -12)
    if (box && ev.clientY > box.bottom - 50) area!.scrollBy(0, 12)
  }
  const end = async (ev: PointerEvent) => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', end)
    const target = over.value?.uid
    if (ev.type === 'pointerup' && target && target !== id)
      await (kind === 'task' ? drop(target) : dropProject(target))
    else dragUid.value = over.value = undefined
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)
}

const visibleProjects = computed(() =>
  showClosed.value ? projects.value : projects.value.filter((p) => !p.closed)
)

// completed tasks are hidden by default, like Todoist
const rows = computed(() => {
  if (view.value === 'project')
    return nest(showCompleted.value ? tasks.value : tasks.value.filter((t) => !t.completed))
  const list =
    view.value === 'search'
      ? searchTasks(allTasks.value, query.value)
      : dueView(allTasks.value, view.value)
  return list.map((task) => ({ task, depth: 0 }))
})
const title = computed(
  () =>
    ({
      project: current.value?.name,
      today: $gettext('Today'),
      upcoming: $gettext('Upcoming'),
      search: $gettext('Search results')
    })[view.value]
)
const projectName = (t: Task) => projects.value.find((p) => t.href.startsWith(p.href))?.name ?? ''
const pool = (t: Task) =>
  (view.value === 'project' ? tasks.value : allTasks.value).filter(
    (x) => dirOf(x.href) === dirOf(t.href)
  )
// the task itself and everything below it, so a task cannot become its own parent
function subtree(t: Task): Task[] {
  const all = pool(t)
  const out = [t]
  for (let i = 0; i < out.length; i++) out.push(...all.filter((x) => x.parent === out[i].uid))
  return out
}
const parentChoices = (t: Task) => {
  const below = new Set(subtree(t).map((x) => x.uid))
  return pool(t).filter((x) => !below.has(x.uid) && !x.completed)
}
const priorityColor = (p: number) =>
  ({ 1: '#d1453b', 2: '#eb8909', 3: '#246fe0' })[Math.ceil(p / 3)] ?? ''

async function run<T>(fn: () => Promise<T>) {
  error.value = ''
  try {
    return await fn()
  } catch (e) {
    error.value = String(e)
  }
}

async function dav(method: string, url: string, body: string) {
  const res = await makeRequest(method as Args[0], url, {
    data: body,
    headers: { Depth: '1', ...xml }
  })
  return res.data as string
}

async function select(p: Project) {
  current.value = p
  view.value = 'project'
  query.value = ''
  await run(async () => {
    tasks.value = parseTasks(await dav('REPORT', origin + p.href, REPORT_TASKS))
  })
}

// shortcut: one REPORT per open project on every refresh of Today/Upcoming/search, fine for tens of projects
async function loadAll() {
  await run(async () => {
    const lists = await Promise.all(
      projects.value
        .filter((p) => !p.closed)
        .map(async (p) => parseTasks(await dav('REPORT', origin + p.href, REPORT_TASKS)))
    )
    allTasks.value = lists.flat()
  })
}

const refresh = () => (view.value === 'project' ? select(current.value!) : loadAll())

async function showView(v: 'today' | 'upcoming') {
  view.value = v
  query.value = ''
  await loadAll()
}

async function onSearch() {
  if (query.value.trim()) {
    if (view.value !== 'search') {
      view.value = 'search'
      await loadAll()
    }
  } else if (view.value === 'search' && current.value) await select(current.value)
}

async function add() {
  const title = newTitle.value.trim()
  if (!title || !current.value) return
  const uid = crypto.randomUUID()
  const order = Math.max(0, ...tasks.value.map((t) => t.order)) + 1
  await run(async () => {
    await makeRequest('PUT', `${origin}${current.value!.href}${uid}.ics`, {
      data: newTaskIcs(uid, title, order),
      headers: { 'Content-Type': 'text/calendar' }
    })
    newTitle.value = ''
    await refresh()
  })
}

const putRaw = (task: Task, data: string) =>
  makeRequest('PUT', origin + task.href, { data, headers: { 'Content-Type': 'text/calendar' } })

function save(task: Task, done: boolean) {
  return run(async () => {
    // shortcut: no If-Match, last write wins; add etag handling when several clients edit at once
    const r = done ? complete(task.raw) : { raw: setDone(task.raw, false), rescheduled: false }
    await putRaw(task, r.raw)
    await refresh()
    return r
  })
}

async function toggle(task: Task, e: Event) {
  const box = e.target as HTMLInputElement
  const done = !task.completed
  // Vue does not re-render an unchanged `checked`, so on failure put the box back to what the server has
  const r = await save(task, done)
  if (!r) {
    box.checked = task.completed
    return
  }
  if (r.rescheduled) {
    box.checked = false
    showMessage({
      title: $gettext('Task rescheduled'),
      desc: task.summary,
      timeout: 10,
      status: 'passive',
      actions: [
        {
          name: 'undo-reschedule',
          icon: { name: 'arrow-go-back' },
          label: () => $gettext('Undo'),
          isVisible: () => true,
          handler: () => void run(async () => (await putRaw(task, task.raw), refresh()))
        }
      ]
    })
    return
  }
  if (done)
    showMessage({
      title: $gettext('Task completed'),
      desc: task.summary,
      timeout: 10,
      status: 'passive',
      actions: [
        {
          name: 'undo-complete',
          icon: { name: 'arrow-go-back' },
          label: () => $gettext('Undo'),
          isVisible: () => true,
          handler: () => void save(task, false)
        }
      ]
    })
}

function openEditor(task: Task) {
  editor.value = {
    uid: task.uid,
    summary: task.summary,
    description: task.description,
    priority: task.priority,
    labels: task.labels.join(', '),
    parent: task.parent,
    project: dirOf(task.href),
    subtask: ''
  }
}

async function saveEditor(task: Task) {
  const e = editor.value!
  const ok = await run(async () => {
    let raw = setFields(task.raw, {
      summary: e.summary.trim(),
      description: e.description,
      priority: e.priority
    })
    raw = setLabels(
      raw,
      e.labels
        .split(',')
        .map((l) => l.trim())
        .filter(Boolean)
    )
    if (e.project === dirOf(task.href)) {
      if (e.parent !== task.parent) raw = setParent(raw, e.parent)
      await putRaw(task, raw)
    } else {
      // move the task with everything below it; the new project has no parent for it
      const moving = subtree(task)
      raw = setParent(raw, '')
      for (const t of moving)
        await makeRequest('PUT', `${origin}${e.project}${t.uid}.ics`, {
          data: t === task ? raw : t.raw,
          headers: { 'Content-Type': 'text/calendar' }
        })
      for (const t of moving) await makeRequest('DELETE', origin + t.href)
    }
    await refresh()
    return true
  })
  if (ok) editor.value = undefined
}

async function addSubtask(task: Task) {
  const title = editor.value!.subtask.trim()
  if (!title) return
  const uid = crypto.randomUUID()
  const order = Math.max(0, ...pool(task).map((t) => t.order)) + 1
  await run(async () => {
    await makeRequest('PUT', `${origin}${dirOf(task.href)}${uid}.ics`, {
      data: newTaskIcs(uid, title, order, new Date(), task.uid),
      headers: { 'Content-Type': 'text/calendar' }
    })
    editor.value!.subtask = ''
    await refresh()
  })
}

// Undo puts the saved iCalendar text back under the same address.
async function remove(task: Task) {
  const ok = await run(async () => {
    await makeRequest('DELETE', origin + task.href)
    await refresh()
    return true
  })
  if (!ok) return
  editor.value = undefined
  showMessage({
    title: $gettext('Task deleted'),
    desc: task.summary,
    timeout: 10,
    status: 'passive',
    actions: [
      {
        name: 'undo-delete',
        icon: { name: 'arrow-go-back' },
        label: () => $gettext('Undo'),
        isVisible: () => true,
        handler: () =>
          void run(async () => {
            await makeRequest('PUT', origin + task.href, {
              data: task.raw,
              headers: { 'Content-Type': 'text/calendar' }
            })
            await refresh()
          })
      }
    ]
  })
}

async function saveDue(task: Task, date: string, time: string) {
  await run(async () => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    await makeRequest('PUT', origin + task.href, {
      data: setDue(task.raw, date && time ? `${date}T${time}` : date, tz),
      headers: { 'Content-Type': 'text/calendar' }
    })
    await refresh()
  })
}

async function drop(targetUid: string) {
  const uid = dragUid.value
  const after = over.value?.after ?? false
  dragUid.value = over.value = undefined
  if (!uid) return
  await run(async () => {
    // shortcut: one PUT per changed task, no If-Match; fine for a single editor
    for (const { task, order } of reorder(tasks.value, uid, targetUid, after)) {
      await makeRequest('PUT', origin + task.href, {
        data: setOrder(task.raw, order),
        headers: { 'Content-Type': 'text/calendar' }
      })
    }
    await refresh()
  })
}

async function dropProject(targetHref: string) {
  const href = dragUid.value
  const after = over.value?.after ?? false
  dragUid.value = over.value = undefined
  if (!href) return
  await run(async () => {
    for (const { project, order } of reorderProjects(projects.value, href, targetHref, after)) {
      await dav('PROPPATCH', origin + project.href, projectOrderBody(order))
    }
    const keep = current.value?.href
    projects.value = parseProjects(await dav('PROPFIND', origin + home, PROPFIND_PROJECTS))
    current.value = projects.value.find((p) => p.href === keep) ?? current.value
  })
}

async function setClosed(project: Project, closed: boolean) {
  const ok = await run(async () => {
    await dav('PROPPATCH', origin + project.href, projectClosedBody(closed))
    projects.value = parseProjects(await dav('PROPFIND', origin + home, PROPFIND_PROJECTS))
    return true
  })
  if (!ok) return
  if (!closed) {
    await select(projects.value.find((p) => p.href === project.href) ?? project)
    return
  }
  if (!showClosed.value) {
    const next = visibleProjects.value[0]
    if (next) await select(next)
    else {
      current.value = undefined
      tasks.value = []
    }
  } else {
    current.value = projects.value.find((p) => p.href === project.href)
  }
  showMessage({
    title: $gettext('Project closed'),
    desc: project.name,
    timeout: 10,
    status: 'passive',
    actions: [
      {
        name: 'undo-close',
        icon: { name: 'arrow-go-back' },
        label: () => $gettext('Undo'),
        isVisible: () => true,
        handler: () => void setClosed(project, false)
      }
    ]
  })
}

onMounted(() =>
  run(async () => {
    home = homeHref(await dav('PROPFIND', base, PROPFIND_PROJECTS), new URL(base).pathname)
    projects.value = parseProjects(await dav('PROPFIND', origin + home, PROPFIND_PROJECTS))
    if (visibleProjects.value.length) await select(visibleProjects.value[0])
  })
)
</script>

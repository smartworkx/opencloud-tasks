export type Action =
  | 'down'
  | 'up'
  | 'top'
  | 'bottom'
  | 'complete'
  | 'edit'
  | 'delete'
  | 'add'
  | 'subtask'
  | 'reminder'
  | 'today'
  | 'upcoming'
  | 'projects'
  | 'search'
  | 'help'

/** Vim-inspired keys. A two-letter key is a sequence, typed one letter after the other. */
export const SHORTCUTS: { keys: string[]; action: Action; label: string; group: string }[] = [
  { keys: ['j'], action: 'down', label: 'Next task', group: 'Move' },
  { keys: ['k'], action: 'up', label: 'Previous task', group: 'Move' },
  { keys: ['gg'], action: 'top', label: 'First task', group: 'Move' },
  { keys: ['G'], action: 'bottom', label: 'Last task', group: 'Move' },
  { keys: ['x'], action: 'complete', label: 'Complete the task', group: 'Task' },
  { keys: ['e', 'Enter'], action: 'edit', label: 'Edit the task', group: 'Task' },
  { keys: ['dd'], action: 'delete', label: 'Delete the task', group: 'Task' },
  { keys: ['o'], action: 'add', label: 'Add a task', group: 'Task' },
  { keys: ['a'], action: 'subtask', label: 'Add a subtask', group: 'Task' },
  { keys: ['r'], action: 'reminder', label: 'Set a reminder', group: 'Task' },
  { keys: ['gt'], action: 'today', label: 'Go to Today', group: 'Go' },
  { keys: ['gu'], action: 'upcoming', label: 'Go to Upcoming', group: 'Go' },
  { keys: ['gp'], action: 'projects', label: 'Go to the projects', group: 'Go' },
  { keys: ['/'], action: 'search', label: 'Search', group: 'Go' },
  { keys: ['?'], action: 'help', label: 'Show this cheat sheet', group: 'Go' }
]

/** Keys of the task editor, which the browser handles itself or the view reads directly. */
export const EDITOR_KEYS = [
  { keys: 'Tab / Shift+Tab', label: 'Next / previous field' },
  { keys: 'Ctrl+Enter', label: 'Save' },
  { keys: 'Esc', label: 'Cancel, close, or leave a field' }
]

const ALL = SHORTCUTS.flatMap((s) => s.keys.map((k) => ({ k, action: s.action })))

/** `buffer` holds the first key of a sequence; the result carries what to keep in it. */
export function matchKey(buffer: string, key: string): { action?: Action; buffer: string } {
  const seq = buffer + key
  const hit = ALL.find((x) => x.k === seq)
  if (hit) return { action: hit.action, buffer: '' }
  if (ALL.some((x) => x.k.length > seq.length && x.k.startsWith(seq))) return { buffer: seq }
  return buffer ? matchKey('', key) : { buffer: '' }
}

/** A key as shown to people: `gg` reads `g g`. */
export const show = (k: string) => (k.length === 2 ? [...k].join(' ') : k)

/** ` (e / Enter)`, for a tooltip on whatever the shortcut does. */
export const hint = (action: Action) =>
  ' (' +
  SHORTCUTS.find((s) => s.action === action)!
    .keys.map(show)
    .join(' / ') +
  ')'

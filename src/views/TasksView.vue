<template>
  <main class="ext:flex ext:h-full ext:flex-col ext:md:flex-row">
    <oc-button
      size="small"
      class="ext:m-2 ext:self-start ext:md:hidden"
      @click="menuOpen = !menuOpen"
    >
      {{ $gettext('Menu') }}
    </oc-button>
    <nav
      ref="nav"
      class="ext:w-full ext:flex-1 ext:overflow-y-auto ext:p-4 ext:md:w-64 ext:md:flex-none ext:md:shrink-0"
      :class="menuOpen ? '' : 'ext:hidden ext:md:block'"
    >
      <input
        ref="searchInput"
        v-model="query"
        type="search"
        class="ext:mb-2 ext:w-full ext:rounded ext:border ext:px-2 ext:py-1"
        :placeholder="$gettext('Search tasks')"
        :title="$gettext('Search tasks') + hint('search')"
        @input="onSearch"
      />
      <div class="ext:mb-4 ext:flex ext:flex-col">
        <button
          v-for="v in ['today', 'upcoming'] as const"
          :key="v"
          class="ext:rounded ext:px-2 ext:py-1 ext:text-left"
          :class="{ 'ext:font-semibold': view === v }"
          :title="(v === 'today' ? $gettext('Today') : $gettext('Upcoming')) + hint(v)"
          @click="showView(v)"
        >
          {{ v === 'today' ? $gettext('Today') : $gettext('Upcoming') }}
        </button>
      </div>
      <h2 class="ext:mb-2 ext:text-lg ext:font-semibold">{{ $gettext('Filters') }}</h2>
      <div class="ext:mb-2 ext:flex ext:flex-col">
        <div v-for="f in filters" :key="f.name" class="ext:flex">
          <button
            class="ext:flex-1 ext:rounded ext:px-2 ext:py-1 ext:text-left"
            :class="{ 'ext:font-semibold': view === 'filter' && activeFilter?.name === f.name }"
            @click="showFilter(f)"
          >
            {{ f.name }}
          </button>
          <oc-button
            size="small"
            appearance="raw"
            :aria-label="$gettext('Delete filter') + ' ' + f.name"
            @click="removeFilter(f)"
          >
            ×
          </oc-button>
        </div>
      </div>
      <form class="ext:mb-4 ext:flex ext:flex-col ext:gap-1" @submit.prevent="addFilter">
        <input
          v-model="filterName"
          class="ext:border ext:px-2"
          :placeholder="$gettext('Filter name')"
        />
        <input
          v-model="filterQuery"
          class="ext:border ext:px-2"
          :placeholder="$gettext('Filter query, e.g. p1 | overdue')"
        />
        <oc-button size="small" submit="submit" appearance="filled">{{
          $gettext('Add filter')
        }}</oc-button>
      </form>
      <h2
        class="ext:mb-2 ext:text-lg ext:font-semibold"
        :title="$gettext('Projects') + hint('projects')"
      >
        {{ $gettext('Projects') }}
      </h2>
      <ul>
        <li
          v-for="p in visibleProjects"
          :key="p.href"
          class="ext:flex ext:items-center"
          :class="{
            'ext:outline ext:outline-2 ext:outline-blue-500': over?.uid === p.href && over.into,
            'ext:border-t-2 ext:border-t-blue-500':
              over?.uid === p.href && !over.after && !over.into,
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
            data-project
            class="ext:flex-1 ext:rounded ext:px-2 ext:py-1 ext:text-left"
            :class="{ 'ext:font-semibold': view === 'project' && p.href === current?.href }"
            @click="select(p)"
          >
            {{ p.name }}
          </button>
          <oc-button
            v-if="!p.closed"
            size="small"
            :title="$gettext('Add task')"
            :aria-label="$gettext('Add task to') + ' ' + p.name"
            @click="addTo(p)"
          >
            +
          </oc-button>
        </li>
      </ul>
      <form class="ext:mt-2" @submit.prevent="addProject">
        <input
          v-model="newProject"
          class="ext:w-full ext:border ext:px-2"
          :placeholder="$gettext('New project')"
        />
      </form>
      <label class="ext:mt-4 ext:flex ext:items-center ext:gap-2 ext:text-sm">
        <input v-model="showClosed" type="checkbox" />
        {{ $gettext('Show closed projects') }}
      </label>
      <h2 class="ext:mb-2 ext:mt-4 ext:text-lg ext:font-semibold">{{ $gettext('Templates') }}</h2>
      <div data-templates class="ext:mb-2 ext:flex ext:flex-col">
        <div v-for="tpl in templates" :key="tpl.name" class="ext:flex">
          <button
            class="ext:flex-1 ext:rounded ext:px-2 ext:py-1 ext:text-left"
            @click="useTemplate(tpl)"
          >
            {{ tpl.name }}
          </button>
          <oc-button
            size="small"
            appearance="raw"
            :aria-label="$gettext('Delete template') + ' ' + tpl.name"
            @click="removeTemplate(tpl)"
          >
            ×
          </oc-button>
        </div>
      </div>
      <form class="ext:flex ext:flex-col ext:gap-1" @submit.prevent="saveTemplate">
        <input
          v-model="templateName"
          class="ext:border ext:px-2"
          :placeholder="$gettext('Template name')"
        />
        <oc-button size="small" submit="submit" appearance="filled">{{
          $gettext('Save project as template')
        }}</oc-button>
      </form>
      <oc-button v-if="canAlert" size="small" class="ext:mt-4" @click="enableAlerts">
        {{ $gettext('Turn on alerts') }}
      </oc-button>
    </nav>
    <section
      ref="scroller"
      class="ext:min-w-0 ext:flex-1 ext:overflow-y-auto ext:p-4"
      :class="menuOpen ? 'ext:hidden ext:md:block' : ''"
    >
      <div class="ext:mb-2 ext:flex ext:flex-wrap ext:items-center ext:gap-x-4 ext:gap-y-1">
        <h1 class="ext:text-2xl ext:font-semibold">{{ title }}</h1>
        <oc-button
          v-if="current && view === 'project'"
          size="small"
          @click="setClosed(current, !current.closed)"
        >
          {{ current.closed ? $gettext('Reopen project') : $gettext('Close project') }}
        </oc-button>
        <oc-button
          v-if="current && view === 'project'"
          size="small"
          @click="projectForm = { name: current.name, goal: goal?.summary ?? '' }"
        >
          {{ $gettext('Edit project') }}
        </oc-button>
        <oc-button
          v-if="current && view === 'project' && !current.closed && otherProjects.length"
          size="small"
          @click="convertTo = ''"
        >
          {{ $gettext('Convert to task') }}
        </oc-button>
      </div>
      <form
        v-if="current && convertTo !== undefined && view === 'project'"
        class="ext:mb-4 ext:flex ext:flex-wrap ext:items-end ext:gap-2"
        @submit.prevent="convertToTask(current)"
      >
        <label
          >{{ $gettext('Make this project one task in') }}
          <select
            v-model="convertTo"
            required
            class="ext:block ext:rounded ext:border ext:border-gray-500 ext:px-2 ext:py-1"
          >
            <option value="" disabled>{{ $gettext('Choose a project') }}</option>
            <option v-for="p in otherProjects" :key="p.href" :value="p.href">{{ p.name }}</option>
          </select>
        </label>
        <oc-button size="small" submit="submit" appearance="filled">{{
          $gettext('Convert')
        }}</oc-button>
        <oc-button size="small" @click="convertTo = undefined">{{ $gettext('Cancel') }}</oc-button>
      </form>
      <form
        v-if="projectForm && view === 'project'"
        data-project-form
        class="ext:mb-4 ext:flex ext:flex-col ext:gap-2"
        @submit.prevent="saveProject"
      >
        <label
          >{{ $gettext('Project name') }}
          <input v-model="projectForm.name" class="ext:w-full ext:border" required />
        </label>
        <label
          >{{ $gettext('Goal') }}
          <textarea
            v-model="projectForm.goal"
            class="ext:w-full ext:border"
            rows="3"
            :required="!!goal"
          />
        </label>
        <div class="ext:flex ext:gap-2">
          <oc-button size="small" submit="submit" appearance="filled">{{
            $gettext('Save')
          }}</oc-button>
          <oc-button size="small" @click="projectForm = undefined">{{
            $gettext('Cancel')
          }}</oc-button>
        </div>
      </form>
      <p v-else-if="goal" data-goal class="ext:mb-2">{{ goal.summary }}</p>
      <div class="ext:mb-2 ext:flex ext:flex-wrap ext:gap-2">
        <oc-button
          v-for="l in ['list', 'board', 'calendar'] as const"
          :key="l"
          size="small"
          :appearance="layout === l ? 'filled' : 'outline'"
          :aria-pressed="layout === l"
          @click="layout = l"
        >
          {{
            { list: $gettext('List'), board: $gettext('Board'), calendar: $gettext('Calendar') }[l]
          }}
        </oc-button>
        <oc-button
          size="small"
          class="ext:hidden ext:md:inline-block"
          :aria-label="$gettext('Keyboard shortcuts')"
          :title="$gettext('Keyboard shortcuts') + hint('help')"
          @click="helpOpen = true"
        >
          ?
        </oc-button>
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
          ref="addInput"
          v-model="newTitle"
          data-add
          class="ext:w-full ext:rounded ext:border ext:px-2 ext:py-1"
          :placeholder="$gettext('Add task')"
          :title="$gettext('Add task') + hint('add')"
        />
      </form>
      <div v-if="layout === 'board'" class="ext:flex ext:gap-4 ext:overflow-x-auto">
        <div v-for="col in columns" :key="col.name" class="ext:w-64 ext:shrink-0">
          <h3 class="ext:mb-2 ext:font-semibold">{{ col.name || $gettext('No section') }}</h3>
          <ul class="ext:m-0 ext:p-0">
            <li
              v-for="t in col.tasks"
              :key="t.uid"
              class="ext:flex ext:flex-wrap ext:items-center ext:gap-2 ext:py-1"
            >
              <input type="checkbox" :checked="t.completed" @change="toggle(t, $event)" />
              <span
                class="ext:cursor-pointer"
                :style="{ color: priorityColor(t.priority) }"
                @click="toggleView(t)"
                @dblclick="editCard(t)"
                >{{ t.summary }}</span
              >
              <oc-button
                size="small"
                appearance="raw"
                :aria-expanded="viewing === t.uid"
                @click="toggleView(t)"
              >
                {{ $gettext('View') }}
              </oc-button>
              <oc-button size="small" appearance="raw" @click="editCard(t)">
                {{ $gettext('Edit') }}
              </oc-button>
              <p
                v-if="viewing === t.uid"
                data-notes
                class="ext:w-full ext:whitespace-pre-line ext:break-words ext:text-sm"
              >
                {{ t.description || $gettext('No notes') }}
              </p>
            </li>
          </ul>
        </div>
      </div>
      <div v-else-if="layout === 'calendar'">
        <div class="ext:mb-2 ext:flex ext:items-center ext:gap-2">
          <oc-button size="small" :aria-label="$gettext('Previous month')" @click="shiftMonth(-1)"
            >‹</oc-button
          >
          <strong>{{ monthTitle }}</strong>
          <oc-button size="small" :aria-label="$gettext('Next month')" @click="shiftMonth(1)"
            >›</oc-button
          >
        </div>
        <div class="ext:grid ext:grid-cols-7 ext:gap-1">
          <div
            v-for="day in grid.flat()"
            :key="day.date"
            :data-date="day.date"
            class="ext:min-h-16 ext:border ext:p-1 ext:text-sm"
            :class="{ 'ext:opacity-40': !day.inMonth }"
          >
            <div>{{ Number(day.date.slice(8)) }}</div>
            <div v-for="t in day.tasks" :key="t.uid" class="ext:flex ext:items-center ext:gap-1">
              <input type="checkbox" :checked="t.completed" @change="toggle(t, $event)" />
              <button class="ext:text-left" @click="editCard(t)">{{ t.summary }}</button>
            </div>
          </div>
        </div>
      </div>
      <ul v-else class="ext:m-0 ext:p-0">
        <li
          v-for="{ task, depth, parent } in rows"
          :key="task.uid"
          class="ext:flex ext:flex-wrap ext:items-center ext:gap-x-2 ext:py-1"
          :style="{ paddingLeft: depth * 1.5 + 'rem' }"
          :class="{
            'ext:border-t-2 ext:border-t-blue-500': over?.uid === task.uid && !over.after,
            'ext:border-b-2 ext:border-b-blue-500': over?.uid === task.uid && over.after,
            'ext:outline ext:outline-2 ext:outline-blue-500': selected === task.uid
          }"
          :data-uid="task.uid"
          :data-selected="selected === task.uid"
        >
          <span
            v-if="view === 'project'"
            class="drag-handle ext:cursor-grab ext:select-none ext:px-2 ext:text-lg ext:opacity-60"
            style="touch-action: none"
            :aria-label="$gettext('Drag to reorder')"
            @pointerdown.prevent="startDrag(task.uid, 'task')"
            >⠿</span
          >
          <button
            v-if="view === 'project'"
            class="ext:w-5"
            :class="{ 'ext:invisible': !parent }"
            :aria-expanded="!collapsed.includes(task.uid)"
            :aria-label="$gettext('Subtasks')"
            :title="$gettext('Show or hide subtasks')"
            @click="toggleCollapsed(task.uid)"
          >
            {{ collapsed.includes(task.uid) ? '▸' : '▾' }}
          </button>
          <input
            type="checkbox"
            :checked="task.completed"
            :title="$gettext('Complete the task') + hint('complete')"
            @change="toggle(task, $event)"
          />
          <span
            class="ext:min-w-32 ext:flex-1 ext:cursor-pointer"
            :class="{ 'ext:line-through ext:opacity-60': task.completed }"
            :style="{ color: priorityColor(task.priority) }"
            @click="toggleView(task)"
            @dblclick="openOn(task, '[data-title]')"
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
            <oc-button v-if="task.due" size="small" @click="saveDue(task, '', '')">
              {{ $gettext('Clear date') }}
            </oc-button>
            <oc-button size="small" @click="editing = undefined">{{ $gettext('Done') }}</oc-button>
          </template>
          <oc-button v-else size="small" appearance="raw" @click="editing = task.uid">
            {{ task.due ? task.due.replace('T', ' ') : $gettext('Set date') }}
          </oc-button>
          <span
            v-if="task.reminder"
            class="ext:text-sm ext:opacity-70"
            :title="$gettext('Reminder')"
            >⏰ {{ task.reminder.replace('T', ' ') }}</span
          >
          <oc-button
            size="small"
            appearance="raw"
            :aria-expanded="viewing === task.uid"
            @click="toggleView(task)"
          >
            {{ $gettext('View') }}
          </oc-button>
          <oc-button
            size="small"
            appearance="raw"
            :title="$gettext('Edit') + hint('edit')"
            @click="openOn(task, '[data-title]')"
          >
            {{ $gettext('Edit') }}
          </oc-button>
          <p
            v-if="viewing === task.uid"
            data-notes
            class="ext:w-full ext:whitespace-pre-line ext:break-words ext:text-sm"
          >
            {{ task.description || $gettext('No notes') }}
          </p>
          <form
            v-if="editor?.uid === task.uid"
            class="ext:flex ext:w-full ext:flex-col ext:gap-2 ext:py-2"
            @submit.prevent="saveEditor(task)"
          >
            <label
              >{{ $gettext('Title') }}
              <input
                v-model="editor.summary"
                data-title
                class="ext:w-full ext:rounded ext:border ext:border-gray-500 ext:px-2 ext:py-1"
                required
              />
            </label>
            <label
              >{{ $gettext('Notes') }}
              <textarea
                v-model="editor.description"
                class="ext:w-full ext:rounded ext:border ext:border-gray-500 ext:px-2 ext:py-1"
                rows="3"
              />
            </label>
            <label
              >{{ $gettext('Priority') }}
              <select
                v-model.number="editor.priority"
                class="ext:block ext:w-full ext:rounded ext:border ext:border-gray-500 ext:px-2 ext:py-1"
              >
                <option :value="1">{{ $gettext('P1 urgent') }}</option>
                <option :value="5">{{ $gettext('P2 high') }}</option>
                <option :value="9">{{ $gettext('P3 medium') }}</option>
                <option :value="0">{{ $gettext('P4 none') }}</option>
              </select>
            </label>
            <label
              >{{ $gettext('Repeat') }}
              <select
                v-model="editor.rrule"
                :disabled="!task.due && !task.rrule"
                class="ext:block ext:w-full ext:rounded ext:border ext:border-gray-500 ext:px-2 ext:py-1"
              >
                <option value="">
                  {{ task.due ? $gettext('Never') : $gettext('Never (set a date first)') }}
                </option>
                <option value="FREQ=DAILY">{{ $gettext('Daily') }}</option>
                <option value="FREQ=WEEKLY">{{ $gettext('Weekly') }}</option>
                <option value="FREQ=MONTHLY">{{ $gettext('Monthly') }}</option>
                <option value="FREQ=MONTHLY;INTERVAL=3">{{ $gettext('Quarterly') }}</option>
                <option value="FREQ=YEARLY">{{ $gettext('Yearly') }}</option>
                <!-- a rule from another client, such as every two weeks, stays as it is -->
                <option
                  v-if="
                    task.rrule &&
                    !/^FREQ=(DAILY|WEEKLY|MONTHLY|MONTHLY;INTERVAL=3|YEARLY)$/.test(task.rrule)
                  "
                  :value="task.rrule"
                >
                  {{ $gettext('Custom') }} ({{ task.rrule }})
                </option>
              </select>
            </label>
            <label
              >{{ $gettext('Labels') }}
              <input
                v-model="editor.labels"
                class="ext:w-full ext:rounded ext:border ext:border-gray-500 ext:px-2 ext:py-1"
              />
            </label>
            <oc-button
              v-if="!editor.reminder"
              size="small"
              class="ext:self-start"
              :title="$gettext('Add reminder') + hint('reminder')"
              @click="editor.reminder = nowLocal()"
            >
              {{ $gettext('Add reminder') }}
            </oc-button>
            <template v-else>
              <!-- two fields: Firefox on Android has no time picker in a datetime-local one -->
              <label
                >{{ $gettext('Reminder') }}
                <input
                  :value="editor.reminder.slice(0, 10)"
                  data-reminder
                  type="date"
                  class="ext:w-full ext:rounded ext:border ext:border-gray-500 ext:px-2 ext:py-1"
                  @change="setReminderAt(inputValue($event), editor.reminder.slice(11))"
                />
              </label>
              <label
                >{{ $gettext('Reminder time') }}
                <input
                  :value="editor.reminder.slice(11)"
                  type="time"
                  class="ext:w-full ext:rounded ext:border ext:border-gray-500 ext:px-2 ext:py-1"
                  @change="setReminderAt(editor.reminder.slice(0, 10), inputValue($event))"
                />
              </label>
              <oc-button size="small" class="ext:self-start" @click="editor.reminder = ''">
                {{ $gettext('Clear reminder') }}
              </oc-button>
            </template>
            <label
              >{{ $gettext('Parent') }}
              <select
                v-model="editor.parent"
                class="ext:block ext:w-full ext:rounded ext:border ext:border-gray-500 ext:px-2 ext:py-1"
              >
                <option value="">{{ $gettext('No parent') }}</option>
                <option v-for="c in parentChoices(task)" :key="c.uid" :value="c.uid">
                  {{ c.summary }}
                </option>
              </select>
            </label>
            <label
              >{{ $gettext('Project') }}
              <select
                v-model="editor.project"
                class="ext:block ext:w-full ext:rounded ext:border ext:border-gray-500 ext:px-2 ext:py-1"
              >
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
                data-subtask
                class="ext:flex-1 ext:border"
                :aria-label="$gettext('New subtask')"
              />
              <oc-button
                size="small"
                :title="$gettext('Add subtask') + hint('subtask')"
                @click="addSubtask(task)"
              >
                {{ $gettext('Add subtask') }}
              </oc-button>
            </div>
            <div class="ext:flex ext:gap-2">
              <oc-button size="small" submit="submit" appearance="filled">{{
                $gettext('Save')
              }}</oc-button>
              <oc-button size="small" @click="editor = undefined">{{
                $gettext('Cancel')
              }}</oc-button>
              <oc-button
                size="small"
                :title="$gettext('Delete') + hint('delete')"
                @click="remove(task)"
              >
                {{ $gettext('Delete') }}
              </oc-button>
              <oc-button size="small" @click="convertToProject(task)">
                {{ $gettext('Convert to project') }}
              </oc-button>
            </div>
          </form>
        </li>
      </ul>
    </section>
    <div
      v-if="helpOpen"
      class="ext:fixed ext:inset-0 ext:z-50 ext:flex ext:items-center ext:justify-center ext:bg-black/40 ext:p-4"
      @click.self="helpOpen = false"
    >
      <div
        ref="helpBox"
        role="dialog"
        aria-modal="true"
        tabindex="-1"
        :aria-label="$gettext('Keyboard shortcuts')"
        class="ext:max-h-[85vh] ext:w-full ext:max-w-lg ext:overflow-y-auto ext:rounded ext:p-4 ext:shadow-lg"
        style="
          background: var(--oc-color-background-default, #fff);
          color: var(--oc-color-text-default, #000);
        "
      >
        <h2 class="ext:mb-2 ext:text-lg ext:font-semibold">{{ $gettext('Keyboard shortcuts') }}</h2>
        <section v-for="g in helpGroups" :key="g.name" class="ext:mb-3">
          <h3 class="ext:mb-1 ext:font-semibold">{{ g.name }}</h3>
          <div
            v-for="row in g.items"
            :key="row.keys"
            class="ext:flex ext:justify-between ext:gap-4 ext:py-0.5"
          >
            <span>{{ row.label }}</span>
            <kbd class="ext:whitespace-nowrap ext:rounded ext:border ext:px-1 ext:text-sm">{{
              row.keys
            }}</kbd>
          </div>
        </section>
      </div>
    </div>
  </main>
</template>

<script lang="ts" setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
import {
  useAppsStore,
  useAuthService,
  useMessages,
  useRequest,
  useRouter
} from '@opencloud-eu/web-pkg'
import { useGettext } from 'vue3-gettext'
import {
  PROPFIND_PROJECTS,
  PROPFIND_PUSH,
  addSubscription,
  pushBody,
  PROPFIND_SETTINGS,
  REPORT_TASKS,
  boardColumns,
  complete,
  dueView,
  fromTemplate,
  homeHref,
  monthGrid,
  nest,
  newProjectBody,
  newTaskIcs,
  parseFilter,
  parseProjects,
  parseSettings,
  parseTasks,
  projectClosedBody,
  projectNameBody,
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
  setReminder,
  nowLocal,
  settingsBody,
  toTemplate,
  type Project,
  type Task,
  type Template
} from '../caldav'
import { EDITOR_KEYS, SHORTCUTS, hint, matchKey, show, type Action } from '../keys'

const { makeRequest: send } = useRequest()
const authService = useAuthService()
const { showMessage } = useMessages()
const { $gettext } = useGettext()
const showCompleted = ref(false)
const showClosed = ref(false)
const editing = ref<string>()
const projectForm = ref<{ name: string; goal: string }>()
const convertTo = ref<string>() // href of the chosen project, '' while none is chosen, undefined when the form is closed
const viewing = ref<string>() // the task whose notes are shown
const editor = ref<{
  uid: string
  summary: string
  description: string
  priority: number
  rrule: string
  labels: string
  reminder: string
  parent: string
  project: string
  subtask: string
}>()
const view = ref<'project' | 'today' | 'upcoming' | 'search' | 'filter'>('project')
const menuOpen = ref(false) // phones only: the sidebar sits behind a Menu button
const query = ref('')
const allTasks = ref<Task[]>([])
const dirOf = (href: string) => href.replace(/[^/]+$/, '')

// The layout is a per-device choice and stays in this browser; filters and templates are synced through CalDAV (see persist).
function stored<T>(key: string, init: T): Ref<T> {
  const k = `opencloud-tasks:${key}`
  let v = init
  try {
    const raw = localStorage.getItem(k)
    if (raw) v = JSON.parse(raw)
  } catch {
    // a corrupt entry is replaced by the default
  }
  const r = ref(v) as Ref<T>
  watch(r, (n) => localStorage.setItem(k, JSON.stringify(n)), { deep: true })
  return r
}
const filters = ref<{ name: string; query: string }[]>([])
const templates = ref<Template[]>([])
const layout = stored<'list' | 'board' | 'calendar'>('layout', 'list')
const collapsed = stored<string[]>('collapsed', []) // uids of tasks with hidden subtasks
const activeFilter = ref<{ name: string; query: string }>()
const filterName = ref('')
const filterQuery = ref('')
const templateName = ref('')
const newProject = ref('')
const cal = ref({ year: new Date().getFullYear(), month: new Date().getMonth() })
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
const over = ref<{ uid: string; after: boolean; into?: boolean }>() // into: a task over a project

const scroller = ref<HTMLElement>()
const nav = ref<HTMLElement>()
const searchInput = ref<HTMLInputElement>()
const addInput = ref<HTMLInputElement>()
const helpBox = ref<HTMLElement>()
const helpOpen = ref(false)
const selected = ref<string>() // the task the keyboard acts on

// Pointer events (not HTML5 drag and drop) so the handle works with a finger as well as a mouse.
function startDrag(id: string, kind: 'task' | 'project') {
  dragUid.value = id
  const key = kind === 'task' ? 'uid' : 'href'
  const move = (ev: PointerEvent) => {
    const el = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null
    const row = el?.closest<HTMLElement>(`[data-${key}]`)
    const inNav = kind === 'project' || !!nav.value?.contains(el)
    if (kind === 'task' && inNav) {
      const href = el?.closest<HTMLElement>('[data-href]')?.dataset.href
      const p = projects.value.find((x) => x.href === href)
      over.value =
        p && !p.closed && p.href !== current.value?.href
          ? { uid: p.href, after: false, into: true }
          : undefined
    } else if (row) {
      const r = row.getBoundingClientRect()
      over.value = { uid: row.dataset[key]!, after: ev.clientY > r.top + r.height / 2 }
    }
    const area = (inNav ? nav.value : scroller.value) as HTMLElement | undefined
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
  if (view.value === 'project') {
    const all = nest(showCompleted.value ? tasks.value : tasks.value.filter((t) => !t.completed))
    let hideBelow = Infinity // depth of the collapsed task we are under
    return all
      .map((r, i) => ({ ...r, parent: (all[i + 1]?.depth ?? 0) > r.depth }))
      .filter(({ task, depth }) => {
        if (depth > hideBelow) return false
        // the board and calendar have no arrow to open a task again, so they show everything
        const closed = layout.value === 'list' && collapsed.value.includes(task.uid)
        hideBelow = closed ? depth : Infinity
        return true
      })
  }
  const f =
    view.value === 'filter' ? parseFilter(activeFilter.value!.query, filterCtx()) : undefined
  const list =
    view.value === 'search'
      ? searchTasks(allTasks.value, query.value)
      : view.value === 'filter'
        ? allTasks.value
            .filter((t) => !t.completed && f?.(t))
            .sort(
              (a, b) =>
                (a.due || '9999').localeCompare(b.due || '9999') ||
                (a.priority || 10) - (b.priority || 10)
            )
        : dueView(allTasks.value, view.value)
  return list.map((task) => ({ task, depth: 0, parent: false }))
})
const filterCtx = () => ({ now: new Date(), project: projectName })
const shown = computed(() => rows.value.map((r) => r.task))
const columns = computed(() => boardColumns(shown.value))
const grid = computed(() => monthGrid(cal.value.year, cal.value.month, shown.value))
const monthTitle = computed(() =>
  new Date(cal.value.year, cal.value.month).toLocaleString(undefined, {
    month: 'long',
    year: 'numeric'
  })
)
function shiftMonth(n: number) {
  const d = new Date(cal.value.year, cal.value.month + n)
  cal.value = { year: d.getFullYear(), month: d.getMonth() }
}
// a double click also fires two clicks: the notes open and close again, and the editor opens
function toggleView(task: Task) {
  viewing.value = viewing.value === task.uid ? undefined : task.uid
}

function toggleCollapsed(uid: string) {
  collapsed.value = collapsed.value.includes(uid)
    ? collapsed.value.filter((u) => u !== uid)
    : [...collapsed.value, uid]
}

function editCard(task: Task) {
  layout.value = 'list'
  void openOn(task, '[data-title]')
}
const title = computed(
  () =>
    ({
      project: current.value?.name,
      today: $gettext('Today'),
      upcoming: $gettext('Upcoming'),
      search: $gettext('Search results'),
      filter: activeFilter.value?.name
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
const otherProjects = computed(() =>
  projects.value.filter((p) => !p.closed && p.href !== current.value?.href)
)
// only at the top level: a goal below a task belongs to a project that was converted to that task
const goal = computed(() =>
  view.value === 'project'
    ? tasks.value.find(
        (t) =>
          !t.completed && t.labels.includes('goal') && !tasks.value.some((x) => x.uid === t.parent)
      )
    : undefined
)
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

async function dav(method: string, url: string, body: string, depth = '1') {
  const res = await makeRequest(method as Args[0], url, {
    data: body,
    headers: { Depth: depth, ...xml }
  })
  return res.data as string
}

async function select(p: Project) {
  menuOpen.value = false
  if (p.href !== current.value?.href) projectForm.value = convertTo.value = undefined
  current.value = p
  view.value = 'project'
  query.value = ''
  await run(async () => {
    tasks.value = parseTasks(await dav('REPORT', origin + p.href, REPORT_TASKS))
  })
}

async function addTo(p: Project) {
  await select(p)
  await focusIn('main input[data-add]')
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
  menuOpen.value = false
  view.value = v
  query.value = ''
  await loadAll()
}

async function loadSettings() {
  const s = parseSettings(await dav('PROPFIND', origin + home, PROPFIND_SETTINGS, '0'))
  filters.value = s.filters
  templates.value = s.templates
}

// shortcut: the whole value is written each time and the last write wins, fine for one person
async function persist() {
  await run(() =>
    dav(
      'PROPPATCH',
      origin + home,
      settingsBody({ filters: filters.value, templates: templates.value })
    )
  )
}

// an emptied field keeps the old value; "Clear reminder" removes it
function setReminderAt(date: string, time: string) {
  if (editor.value && date && time) editor.value.reminder = `${date}T${time}`
}

// The public VAPID key comes from apps.yaml; without it (or without push support) there is no button.
const vapidPublicKey = useAppsStore().externalAppConfig.tasks?.vapidPublicKey as string | undefined
const canAlert = !!vapidPublicKey && 'serviceWorker' in navigator && 'PushManager' in window

async function enableAlerts() {
  // asked first: browsers only show the prompt directly after a click
  if ((await Notification.requestPermission()) !== 'granted') {
    error.value = $gettext('Notifications are blocked for this site in your browser')
    return
  }
  await run(async () => {
    const sw = await navigator.serviceWorker.register(
      new URL('/assets/apps/tasks/sw.js', origin).href
    )
    // this page is outside the worker's scope, so serviceWorker.ready would never resolve
    const worker = sw.installing ?? sw.waiting
    if (worker && !sw.active)
      await new Promise<void>((resolve, reject) =>
        worker.addEventListener('statechange', () => {
          if (worker.state === 'activated') resolve()
          if (worker.state === 'redundant') reject(new Error('service worker failed'))
        })
      )
    const sub = await sw.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: vapidPublicKey
    })
    const stored = await dav('PROPFIND', origin + home, PROPFIND_PUSH, '0')
    await dav('PROPPATCH', origin + home, pushBody(addSubscription(stored, sub.toJSON())))
    showMessage({ title: $gettext('Alerts are on for this device') })
  })
}

async function showFilter(f: { name: string; query: string }) {
  menuOpen.value = false
  activeFilter.value = f
  view.value = 'filter'
  query.value = ''
  await loadAll()
}

async function addFilter() {
  const name = filterName.value.trim()
  const q = filterQuery.value.trim()
  if (!name || !q) return
  if (!parseFilter(q, filterCtx())) {
    error.value = $gettext('Invalid filter query')
    return
  }
  error.value = ''
  filters.value = [...filters.value.filter((f) => f.name !== name), { name, query: q }]
  filterName.value = filterQuery.value = ''
  await persist()
}

async function removeFilter(f: { name: string; query: string }) {
  filters.value = filters.value.filter((x) => x.name !== f.name)
  await persist()
  if (view.value === 'filter' && activeFilter.value?.name === f.name && current.value)
    await select(current.value)
}

async function createProject(name: string): Promise<Project | undefined> {
  const href = `${home}${crypto.randomUUID()}/`
  const ok = await run(async () => {
    const order = Math.max(0, ...projects.value.map((p) => p.order)) + 1
    await makeRequest('MKCOL' as Args[0], origin + href, {
      data: newProjectBody(name, order),
      headers: xml
    })
    projects.value = parseProjects(await dav('PROPFIND', origin + home, PROPFIND_PROJECTS))
    return true
  })
  return ok ? projects.value.find((p) => p.href === href) : undefined
}

async function addProject() {
  const name = newProject.value.trim()
  if (!name) return
  const p = await createProject(name)
  if (!p) return
  newProject.value = ''
  await select(p)
}

async function saveTemplate() {
  const name = templateName.value.trim()
  if (!name || view.value !== 'project') return
  templates.value = [
    ...templates.value.filter((t) => t.name !== name),
    toTemplate(name, tasks.value)
  ]
  templateName.value = ''
  await persist()
}

async function removeTemplate(tpl: Template) {
  templates.value = templates.value.filter((t) => t.name !== tpl.name)
  await persist()
}

async function useTemplate(tpl: Template) {
  const p = await createProject(tpl.name)
  if (!p) return
  await run(async () => {
    for (const { uid, ics } of fromTemplate(tpl))
      await makeRequest('PUT', `${origin}${p.href}${uid}.ics`, {
        data: ics,
        headers: { 'Content-Type': 'text/calendar' }
      })
  })
  await select(p)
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

async function toggle(task: Task, e?: Event) {
  const box = e?.target as HTMLInputElement | undefined // no event when the key x completes it
  const done = !task.completed
  // Vue does not re-render an unchanged `checked`, so on failure put the box back to what the server has
  const r = await save(task, done)
  if (!r) {
    if (box) box.checked = task.completed
    return
  }
  if (r.rescheduled) {
    if (box) box.checked = false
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
    rrule: task.rrule,
    labels: task.labels.join(', '),
    reminder: task.reminder,
    parent: task.parent,
    project: dirOf(task.href),
    subtask: ''
  }
}

// Moves the task with everything below it; the new project has no parent for it.
async function moveToProject(task: Task, raw: string, project: string) {
  const moving = subtree(task)
  for (const t of moving)
    await makeRequest('PUT', `${origin}${project}${t.uid}.ics`, {
      data: t === task ? setParent(raw, '') : t.raw,
      headers: { 'Content-Type': 'text/calendar' }
    })
  for (const t of moving) await makeRequest('DELETE', origin + t.href)
}

async function saveEditor(task: Task) {
  const e = editor.value!
  const ok = await run(async () => {
    let raw = setFields(task.raw, {
      summary: e.summary.trim(),
      description: e.description,
      priority: e.priority,
      rrule: e.rrule
    })
    raw = setLabels(
      raw,
      e.labels
        .split(',')
        .map((l) => l.trim())
        .filter(Boolean)
    )
    if (e.reminder !== task.reminder) raw = setReminder(raw, e.reminder)
    if (e.project === dirOf(task.href)) {
      if (e.parent !== task.parent) raw = setParent(raw, e.parent)
      await putRaw(task, raw)
    } else {
      await moveToProject(task, raw, e.project)
    }
    await refresh()
    return true
  })
  if (ok && editor.value === e) editor.value = undefined // not one opened meanwhile
}

// The task moves along with its notes and subtasks, as the first thing to do in the new project.
async function convertToProject(task: Task) {
  const e = editor.value!
  const name = e.summary.trim()
  if (!name) return
  const p = await createProject(name)
  if (!p) return
  e.project = p.href
  await saveEditor(task)
  if (editor.value === e) return // still open when the move failed
  await select(p)
  const goals = tasks.value.filter((t) => t.parent === task.uid && t.labels.includes('goal'))
  if (!goals.length) return
  await run(async () => {
    for (const t of goals) await putRaw(t, setParent(t.raw, '')) // it is the goal of the project again
    await refresh()
  })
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
  const { after = false, into = false } = over.value ?? {}
  dragUid.value = over.value = undefined
  if (!uid) return
  if (into) {
    const task = tasks.value.find((t) => t.uid === uid)
    if (task)
      await run(async () => {
        await moveToProject(task, task.raw, targetUid)
        await refresh()
      })
    return
  }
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

// The goal is the task with the label goal: change its title, or add it when there is none yet.
async function saveProject() {
  const form = projectForm.value!
  const p = current.value!
  const old = goal.value
  const name = form.name.trim()
  const text = form.goal.replace(/\s+/g, ' ').trim()
  if (!name || (old && !text)) return
  await run(async () => {
    if (name !== p.name) await dav('PROPPATCH', origin + p.href, projectNameBody(name))
    if (old && text !== old.summary) await putRaw(old, setFields(old.raw, { summary: text }))
    if (!old && text) {
      const uid = crypto.randomUUID()
      const order = Math.max(0, ...tasks.value.map((t) => t.order)) + 1
      await makeRequest('PUT', `${origin}${p.href}${uid}.ics`, {
        data: setLabels(newTaskIcs(uid, text, order), ['goal']),
        headers: { 'Content-Type': 'text/calendar' }
      })
    }
    projects.value = parseProjects(await dav('PROPFIND', origin + home, PROPFIND_PROJECTS))
    if (projectForm.value !== form) return // another project was opened meanwhile
    projectForm.value = undefined
    await select(projects.value.find((x) => x.href === p.href) ?? p)
  })
}

// The project becomes one task in the chosen project, with all its tasks below it. Convert to project brings it back.
async function convertToTask(project: Project) {
  const target = otherProjects.value.find((p) => p.href === convertTo.value)
  if (!target) return
  await run(async () => {
    const load = async (p: Project) =>
      parseTasks(await dav('REPORT', origin + p.href, REPORT_TASKS))
    const put = (uid: string, data: string) =>
      makeRequest('PUT', `${origin}${target.href}${uid}.ics`, {
        data,
        headers: { 'Content-Type': 'text/calendar' }
      })
    const moving = await load(project)
    const uids = new Set(moving.map((t) => t.uid))
    const order = Math.max(0, ...(await load(target)).map((t) => t.order)) + 1
    const top = crypto.randomUUID()
    await put(top, newTaskIcs(top, project.name, order))
    for (const t of moving) await put(t.uid, uids.has(t.parent) ? t.raw : setParent(t.raw, top))
    // only after every copy is saved
    for (const t of moving) await makeRequest('DELETE', origin + t.href)
    await dav('PROPPATCH', origin + project.href, projectClosedBody(true))
    projects.value = parseProjects(await dav('PROPFIND', origin + home, PROPFIND_PROJECTS))
    await select(target)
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

const helpGroups = computed(() => [
  ...['Move', 'Task', 'Go'].map((name) => ({
    name: $gettext(name),
    items: SHORTCUTS.filter((s) => s.group === name).map((s) => ({
      keys: s.keys.map(show).join(' / '),
      label: $gettext(s.label)
    }))
  })),
  {
    name: $gettext('In the editor'),
    items: EDITOR_KEYS.map((k) => ({ ...k, label: $gettext(k.label) }))
  }
])

// The keys, vim style. Letters typed into a field are never shortcuts.
let keyBuffer = ''
let keyTimer: ReturnType<typeof setTimeout> | undefined
const focusIn = async (selector: string) => {
  await nextTick()
  const el = document.querySelector<HTMLInputElement>(selector)
  el?.focus()
  el?.select?.()
}
const selectedTask = () => shown.value.find((t) => t.uid === selected.value)

function move(to: 'first' | 'last' | number) {
  const list = shown.value
  if (!list.length) return
  const at = list.findIndex((t) => t.uid === selected.value)
  const i =
    to === 'first'
      ? 0
      : to === 'last'
        ? list.length - 1
        : Math.min(list.length - 1, Math.max(0, at + to))
  selected.value = list[at < 0 && to === 1 ? 0 : i].uid
  document.querySelector(`[data-uid="${selected.value}"]`)?.scrollIntoView?.({ block: 'nearest' })
}

async function openOn(task: Task, selector: string, prepare?: () => void) {
  // open the tasks above it, or the editor stays hidden (from the board or calendar)
  for (let t: Task | undefined = task; t?.parent;) {
    const up: string = t.parent
    collapsed.value = collapsed.value.filter((u) => u !== up)
    t = pool(task).find((x) => x.uid === up)
  }
  openEditor(task)
  prepare?.()
  await focusIn(`[data-uid="${task.uid}"] ${selector}`)
}

function runAction(action: Action) {
  const task = selectedTask()
  const needsTask = ['complete', 'edit', 'delete', 'subtask', 'reminder'].includes(action)
  if (needsTask && !task) return
  switch (action) {
    case 'down':
      return move(1)
    case 'up':
      return move(-1)
    case 'top':
      return move('first')
    case 'bottom':
      return move('last')
    case 'complete':
      return void toggle(task!)
    case 'edit':
      return void openOn(task!, '[data-title]')
    case 'delete':
      return void remove(task!)
    case 'subtask':
      return void openOn(task!, '[data-subtask]')
    case 'reminder':
      return void openOn(task!, '[data-reminder]', () => {
        if (!editor.value!.reminder) editor.value!.reminder = nowLocal()
      })
    case 'add':
      if (view.value !== 'project') return
      menuOpen.value = false
      return void focusIn('main input[data-add]')
    case 'search':
      menuOpen.value = true
      return void focusIn('nav input[type=search]')
    case 'today':
      return void showView('today')
    case 'upcoming':
      return void showView('upcoming')
    case 'projects':
      menuOpen.value = true
      return void focusIn('nav [data-project]')
    case 'help':
      helpOpen.value = !helpOpen.value
  }
}

function onKey(e: KeyboardEvent) {
  const typing = !!(e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]')
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && editor.value) {
    const t = shown.value.find((x) => x.uid === editor.value!.uid)
    if (t) void saveEditor(t)
    return
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (e.key === 'Escape') {
    if (helpOpen.value) helpOpen.value = false
    else if (editor.value) editor.value = undefined
    else if (typing) (e.target as HTMLElement).blur()
    else if (viewing.value) viewing.value = undefined
    else selected.value = undefined
    keyBuffer = ''
    return
  }
  if (typing || editor.value || (helpOpen.value && e.key !== '?')) return
  const m = matchKey(keyBuffer, e.key)
  keyBuffer = m.buffer
  clearTimeout(keyTimer)
  if (keyBuffer) keyTimer = setTimeout(() => (keyBuffer = ''), 1000)
  if (!m.action) return
  e.preventDefault()
  void runAction(m.action)
}

watch(helpOpen, async (open) => {
  if (open) {
    await nextTick()
    helpBox.value?.focus()
  }
})
onMounted(() => window.addEventListener('keydown', onKey))
onUnmounted(() => window.removeEventListener('keydown', onKey))

onMounted(() =>
  run(async () => {
    home = homeHref(await dav('PROPFIND', base, PROPFIND_PROJECTS), new URL(base).pathname)
    await loadSettings() // before the projects, so a filter added right away is not overwritten by a late load
    projects.value = parseProjects(await dav('PROPFIND', origin + home, PROPFIND_PROJECTS))
    // ?add=<project> opens that project ready to type, for a shortcut on a phone's home screen
    const name = String(router.currentRoute.value.query.add ?? '')
    const target = projects.value.find(
      (p) => !p.closed && p.name.toLowerCase() === name.toLowerCase()
    )
    if (target) {
      // OpenCloud's manifest has start_url "/", which a home screen shortcut would open instead of this link
      document.querySelector('link[rel="manifest"]')?.remove()
      return addTo(target)
    }
    if (visibleProjects.value.length) await select(visibleProjects.value[0])
    if (name) error.value = $gettext('No open project named "%{name}"', { name })
  })
)
</script>

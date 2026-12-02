<script setup lang="ts">
// Calendrier de sélection d'une période, selon le modèle « grid » de WAI-ARIA
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { findOverlap, statusLabel, type ExistingAbsence } from '@/utils/absence'
import {
  addDays,
  addMonths,
  daysInMonth,
  formatDate,
  formatMonth,
  holidayName,
  isValidDate,
  isWeekend,
  weekdayIndex,
} from '@/utils/dates'

const start = defineModel<string>('start', { required: true })
const end = defineModel<string>('end', { required: true })

const props = defineProps<{
  today: string
  absences: ExistingAbsence[]
}>()

const emit = defineEmits<{
  complete: [] // la date de début et la date de fin viennent d'être choisies
}>()

const WEEKDAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']

const isSelectable = (date: string) => isValidDate(date) && date >= props.today

// Un seul jour de la grille est atteignable avec Tab ; il détermine aussi le mois affiché
const focusedDate = ref(isSelectable(start.value) ? start.value : props.today)
const grid = useTemplateRef<HTMLTableElement>('grid')
const announcement = ref('')

const monthStart = computed(() => `${focusedDate.value.slice(0, 7)}-01`)
const isFirstMonth = computed(() => monthStart.value <= props.today)

function describeDay(date: string) {
  const holiday = holidayName(date)
  const isPast = date < props.today
  const absence = isPast ? undefined : findOverlap(props.absences, date, date)
  const isStart = date === start.value
  const isEnd = date === end.value
  const inRange = start.value !== '' && date > start.value && date < end.value

  let reason = ''
  if (isPast) reason = 'date passée'
  else if (absence) reason = `déjà prise par une demande ${statusLabel(absence)}`

  // Tout ce que montre le dessin de la case est aussi dit au lecteur d'écran
  const label = [
    formatDate(date),
    date === props.today && 'aujourd’hui',
    holiday ? `jour férié (${holiday})` : isWeekend(date) && 'week-end',
    reason && `non sélectionnable : ${reason}`,
    isStart && 'début de la période',
    isEnd && 'fin de la période',
    inRange && 'dans la période',
  ]
    .filter(Boolean)
    .join(', ')

  let marker = ''
  if (isStart && isEnd) marker = 'D+F'
  else if (isStart) marker = 'Début'
  else if (isEnd) marker = 'Fin'
  else if (holiday) marker = 'Férié'

  return {
    date,
    number: Number(date.slice(8)),
    label,
    marker,
    reason,
    isPast,
    isStart,
    isEnd,
    inRange,
    isNonWorking: Boolean(holiday) || isWeekend(date),
    absence,
  }
}

type Day = ReturnType<typeof describeDay>

// Semaines du mois affiché ; null représente une case vide
const weeks = computed(() => {
  const cells: (Day | null)[] = Array(weekdayIndex(monthStart.value)).fill(null)
  for (let offset = 0; offset < daysInMonth(monthStart.value); offset++) {
    cells.push(describeDay(addDays(monthStart.value, offset)))
  }
  while (cells.length % 7 !== 0) cells.push(null)

  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7))
})

// Une date saisie dans un champ fait afficher le mois correspondant
watch([start, end], ([newStart, newEnd], [oldStart]) => {
  const changed = newStart !== oldStart ? newStart : newEnd
  if (isSelectable(changed)) focusedDate.value = changed
})

async function moveFocus(date: string) {
  focusedDate.value = date < props.today ? props.today : date
  await nextTick()
  grid.value?.querySelector<HTMLButtonElement>(`[data-date="${focusedDate.value}"]`)?.focus()
}

function showMonth(offset: number) {
  const target = addMonths(focusedDate.value, offset)
  focusedDate.value = target < props.today ? props.today : target
}

function handleKeydown(event: KeyboardEvent, date: string) {
  const monthStep = event.shiftKey ? 12 : 1
  const targets: Record<string, () => string> = {
    ArrowLeft: () => addDays(date, -1),
    ArrowRight: () => addDays(date, 1),
    ArrowUp: () => addDays(date, -7),
    ArrowDown: () => addDays(date, 7),
    Home: () => addDays(date, -weekdayIndex(date)),
    End: () => addDays(date, 6 - weekdayIndex(date)),
    PageUp: () => addMonths(date, -monthStep),
    PageDown: () => addMonths(date, monthStep),
  }
  const target = targets[event.key]
  if (!target) return

  event.preventDefault()
  moveFocus(target())
}

// Premier choix : le début. Second choix : la fin. Un choix de plus recommence.
function selectDay(day: Day) {
  if (!day.isPast) moveFocus(day.date)

  if (day.reason) {
    announcement.value = `${formatDate(day.date)} ne peut pas être choisi : ${day.reason}.`
    return
  }
  if (!isSelectable(start.value) || end.value || day.date < start.value) {
    start.value = day.date
    end.value = ''
    announcement.value = `Début : ${formatDate(day.date)}. Choisissez maintenant la date de fin.`
    return
  }
  end.value = day.date
  announcement.value = `Fin : ${formatDate(day.date)}.`
  emit('complete')
}

const focusClasses =
  'focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-blue-800'

// Chaque état se distingue par la bordure, un texte ou une icône, pas seulement par la couleur
function dayClasses(day: Day) {
  if (day.isStart || day.isEnd) return 'border-2 border-blue-900 bg-blue-900 font-bold text-white'
  if (day.inRange) {
    return [
      'border-x-2 border-y-4 border-blue-900 bg-blue-100 font-bold text-blue-950',
      day.isNonWorking && 'border-dashed',
    ]
  }
  if (day.isPast) return 'border-2 border-transparent text-slate-700 line-through'
  if (day.absence) return 'border-4 border-double border-slate-900 bg-slate-200 text-slate-900'
  if (day.isNonWorking) {
    return 'border-2 border-dashed border-slate-700 bg-slate-100 text-slate-900 hover:bg-blue-50'
  }
  return 'border-2 border-slate-700 bg-white text-slate-900 hover:bg-blue-50'
}

const monthButtonClasses =
  'flex size-12 shrink-0 items-center justify-center rounded-md border-2 bg-white'
</script>

<template>
  <div
    role="group"
    aria-labelledby="calendar-title"
    class="border-slate-700 sm:rounded-lg sm:border-2 sm:p-4"
  >
    <p id="calendar-title" class="font-semibold">Calendrier</p>
    <p id="calendar-help" class="text-slate-700">
      Choisissez le début puis la fin. Pour une seule journée, choisissez deux fois la même date. Au
      clavier : flèches pour changer de jour, Page précédente et Page suivante pour changer de mois,
      Entrée pour choisir.
    </p>

    <!-- mousedown.prevent : cliquer dans le calendrier ne déplace pas la page avant le clic -->
    <div class="mt-3 flex items-center justify-between gap-2">
      <button
        id="previous-month"
        type="button"
        aria-label="Mois précédent"
        :aria-disabled="isFirstMonth"
        :class="[
          monthButtonClasses,
          focusClasses,
          isFirstMonth
            ? 'cursor-not-allowed border-dashed border-slate-700 text-slate-700'
            : 'cursor-pointer border-blue-900 text-blue-900 hover:bg-blue-50',
        ]"
        @mousedown.prevent
        @click="!isFirstMonth && showMonth(-1)"
      >
        <svg
          aria-hidden="true"
          focusable="false"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="3"
          class="size-6"
        >
          <path d="M15 5 8 12l7 7" />
        </svg>
      </button>
      <p id="calendar-month" aria-live="polite" class="text-lg font-bold first-letter:uppercase">
        {{ formatMonth(monthStart) }}
      </p>
      <button
        id="next-month"
        type="button"
        aria-label="Mois suivant"
        :class="[
          monthButtonClasses,
          focusClasses,
          'cursor-pointer border-blue-900 text-blue-900 hover:bg-blue-50',
        ]"
        @mousedown.prevent
        @click="showMonth(1)"
      >
        <svg
          aria-hidden="true"
          focusable="false"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="3"
          class="size-6"
        >
          <path d="m9 5 7 7-7 7" />
        </svg>
      </button>
    </div>

    <table
      ref="grid"
      role="grid"
      aria-multiselectable="true"
      aria-labelledby="calendar-month"
      aria-describedby="calendar-help"
      class="mt-3 w-full table-fixed border-collapse"
    >
      <thead>
        <tr>
          <th v-for="weekday in WEEKDAYS" :key="weekday" scope="col" :abbr="weekday" class="py-1">
            <span aria-hidden="true">{{ weekday.slice(0, 3) }}.</span>
            <span class="sr-only">{{ weekday }}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(week, weekNumber) in weeks" :key="`${monthStart}-${weekNumber}`">
          <td
            v-for="(day, column) in week"
            :key="day?.date ?? `vide-${column}`"
            :aria-selected="day ? day.isStart || day.isEnd || day.inRange : undefined"
            class="p-0 py-px"
          >
            <button
              v-if="day"
              type="button"
              :data-date="day.date"
              :tabindex="day.date === focusedDate ? 0 : -1"
              :aria-label="day.label"
              :aria-disabled="day.reason ? true : undefined"
              :class="[
                'relative flex h-14 w-full flex-col items-center justify-center rounded-md leading-tight focus-visible:z-10',
                day.reason ? 'cursor-not-allowed' : 'cursor-pointer',
                dayClasses(day),
                focusClasses,
              ]"
              @mousedown.prevent
              @click="selectDay(day)"
              @keydown="handleKeydown($event, day.date)"
            >
              <span :class="day.date === today && 'underline decoration-4 underline-offset-4'">
                {{ day.number }}
              </span>
              <!-- Demande existante : horloge = en attente, coche = approuvée -->
              <svg
                v-if="day.absence && !day.isStart && !day.isEnd"
                aria-hidden="true"
                focusable="false"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="3"
                class="mt-1 size-4"
              >
                <path v-if="day.absence.status === 'APPROVED'" d="m4 12 5 5L20 6" />
                <template v-else>
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 3" />
                </template>
              </svg>
              <span v-else-if="day.marker" class="text-xs">{{ day.marker }}</span>
            </button>
          </td>
        </tr>
      </tbody>
    </table>

    <p class="mt-4 font-semibold">Légende</p>
    <ul class="mt-2 grid gap-2 sm:grid-cols-2">
      <li class="flex items-center gap-2">
        <span
          aria-hidden="true"
          class="flex size-8 shrink-0 items-center justify-center rounded-md border-2 border-blue-900 bg-blue-900 text-xs font-bold text-white"
          >D</span
        >
        Début ou fin de la période
      </li>
      <li class="flex items-center gap-2">
        <span
          aria-hidden="true"
          class="size-8 shrink-0 rounded-md border-x-2 border-y-4 border-blue-900 bg-blue-100"
        />
        Jour dans la période
      </li>
      <li class="flex items-center gap-2">
        <span
          aria-hidden="true"
          class="size-8 shrink-0 rounded-md border-2 border-dashed border-slate-700 bg-slate-100"
        />
        Week-end ou jour férié
      </li>
      <li class="flex items-center gap-2">
        <span
          aria-hidden="true"
          class="flex size-8 shrink-0 items-center justify-center rounded-md border-4 border-double border-slate-900 bg-slate-200"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="3"
            class="size-4"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 3" />
          </svg>
        </span>
        Demande en attente (indisponible)
      </li>
      <li class="flex items-center gap-2">
        <span
          aria-hidden="true"
          class="flex size-8 shrink-0 items-center justify-center rounded-md border-4 border-double border-slate-900 bg-slate-200"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="3"
            class="size-4"
          >
            <path d="m4 12 5 5L20 6" />
          </svg>
        </span>
        Demande approuvée (indisponible)
      </li>
      <li class="flex items-center gap-2">
        <span
          aria-hidden="true"
          class="flex size-8 shrink-0 items-center justify-center text-slate-700 line-through"
          >12</span
        >
        Jour passé (indisponible)
      </li>
    </ul>

    <p class="sr-only" aria-live="polite" aria-atomic="true">{{ announcement }}</p>
  </div>
</template>

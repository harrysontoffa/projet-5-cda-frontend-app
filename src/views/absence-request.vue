<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, useTemplateRef, watch } from 'vue'
import axios from 'axios'
import DateRangeCalendar from '@/components/DateRangeCalendar.vue'
import FieldError from '@/components/FieldError.vue'
import { useApi } from '@/composables/useApi'
import {
  findOverlap,
  normalizeAbsenceTypes,
  statusLabel,
  type AbsenceType,
  type CreateAbsenceRequest,
  type ExistingAbsence,
} from '@/utils/absence'
import { addDays, countWorkingDays, formatDate, isValidDate, todayDate } from '@/utils/dates'

/* -------------------------------------------------------------- Constantes */

const COMMENT_MAX = 255 // VARCHAR(255)
// Pause dans la saisie avant d'afficher une erreur
const TYPING_DELAY_MS = 1500

// Libellé et identifiant HTML de chaque contrôle, dans l'ordre d'affichage
const FIELDS = {
  type: { label: 'Type d’absence', inputId: 'absence-type' },
  startDate: { label: 'Date de début', inputId: 'start-date' },
  endDate: { label: 'Date de fin', inputId: 'end-date' },
  period: { label: 'Période', inputId: 'start-date' },
  comment: { label: 'Commentaire', inputId: 'comment' },
} as const

type FieldName = keyof typeof FIELDS
type DateField = 'startDate' | 'endDate'
const FIELD_NAMES = Object.keys(FIELDS) as FieldName[]
const DATE_FIELDS: DateField[] = ['startDate', 'endDate']

/* ------------------------------------------------------------------- État */

const today = ref(todayDate())

// Chaque ref reçoit la dernière valeur saisie dans son champ
const absenceTypeId = ref<number | null>(null) // id_absence_type du <select>
const startDate = ref('') // 'AAAA-MM-JJ'
const endDate = ref('') // 'AAAA-MM-JJ'
const comment = ref('') // facultatif

// Regroupe les refs pour la validation : form.startDate lit et écrit startDate.value
const form = reactive({
  absenceTypeId,
  startDate,
  endDate,
  comment,
})

// Types d'absence renvoyés par GET /api/absence_types
const absenceTypes = ref<AbsenceType[]>([])
const typesLoading = ref(true)
const typesError = ref('') // échec du chargement de la liste
// Demandes de l'utilisateur connecté (données de démonstration : à remplacer par l'API)
const myAbsences = ref<ExistingAbsence[]>([
  {
    id_absence: 1,
    start_date: addDays(today.value, 13),
    end_date: addDays(today.value, 15),
    status: 'PENDING',
  },
  {
    id_absence: 2,
    start_date: addDays(today.value, 21),
    end_date: addDays(today.value, 22),
    status: 'APPROVED',
  },
])

const api = useApi()
const etat = ref<'repos' | 'envoi' | 'succes' | 'erreur'>('repos')
const messageErreur = ref('') // refus de l'API

const submitAttempted = ref(false)
const announcement = ref('') // message lu par le lecteur d'écran
const statusMessage = ref('') // résultat de l'envoi
const errorSummary = useTemplateRef<HTMLDivElement>('errorSummary')
const startInput = useTemplateRef<HTMLInputElement>('startInput')
const endInput = useTemplateRef<HTMLInputElement>('endInput')

// Saisie incomplète ou date inexistante : le champ renvoie alors une valeur vide
const badInput = reactive<Record<DateField, boolean>>({ startDate: false, endDate: false })
const modified = reactive<Partial<Record<FieldName, boolean>>>({})
const revealed = reactive<Partial<Record<FieldName, boolean>>>({})
const timers: Partial<Record<FieldName, ReturnType<typeof setTimeout>>> = {}

/* ------------------------------------------------------------- Validation */

// RG-DEM-01 : seuls les types actifs sont proposés
const activeTypes = computed(() => absenceTypes.value.filter((type) => type.is_active))
const selectedType = computed(() =>
  activeTypes.value.find((type) => type.id_absence_type === form.absenceTypeId),
)

// Assert\NotBlank + Assert\Positive : un entier strictement positif, jamais une chaîne
const typeError = computed(() => {
  const id: unknown = form.absenceTypeId

  if (id === null || id === '') return 'Sélectionnez un type d’absence.'
  if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) {
    return 'Le type d’absence sélectionné est invalide.'
  }
  if (!selectedType.value) return 'Ce type d’absence n’est pas disponible.'
  return ''
})

// Contrôles communs aux deux dates (RG-DEM-01 : obligatoires)
function validateDate(field: DateField, label: string): string {
  const value = form[field]

  if (badInput[field]) return `La ${label} est incomplète ou n’existe pas.`
  if (!value) return `Saisissez la ${label}.`
  if (!isValidDate(value)) return `La ${label} n’est pas valide.`
  return ''
}

const startDateError = computed(() => {
  const error = validateDate('startDate', 'date de début')
  if (error) return error
  // RG-DEM-03 : date de début non passée
  if (form.startDate < today.value) {
    return `La date de début ne peut pas être passée. Choisissez au plus tôt le ${formatDate(today.value)}.`
  }
  return ''
})

const endDateError = computed(() => {
  const error = validateDate('endDate', 'date de fin')
  if (error) return error
  // RG-DEM-02 : date de début <= date de fin
  if (isValidDate(form.startDate) && form.endDate < form.startDate) {
    return 'La date de fin doit être égale ou postérieure à la date de début.'
  }
  return ''
})

// Estimation affichée à l'écran ; RG-DEM-05 : la valeur officielle vient du serveur
const workingDays = computed(() =>
  startDateError.value || endDateError.value
    ? null
    : countWorkingDays(form.startDate, form.endDate),
)

const periodError = computed(() => {
  if (workingDays.value === null) return ''
  // RG-DEM-04 : au moins un jour ouvré
  if (workingDays.value === 0) {
    return 'La période ne contient aucun jour ouvré : les week-ends et les jours fériés ne comptent pas.'
  }
  // RG-DEM-06 : pas de chevauchement
  const overlap = findOverlap(myAbsences.value, form.startDate, form.endDate)
  if (overlap) {
    return `La période chevauche votre demande ${statusLabel(overlap)} du ${formatDate(overlap.start_date)} au ${formatDate(overlap.end_date)}.`
  }
  return ''
})

const commentLength = computed(() => [...form.comment.trim()].length)
const commentError = computed(() =>
  commentLength.value > COMMENT_MAX
    ? `Le commentaire ne doit pas dépasser ${COMMENT_MAX} caractères (actuellement ${commentLength.value}).`
    : '',
)

// Toutes les erreurs, affichées ou non
const errors = computed<Record<FieldName, string>>(() => ({
  type: typeError.value,
  startDate: startDateError.value,
  endDate: endDateError.value,
  period: periodError.value,
  comment: commentError.value,
}))

// Uniquement les erreurs à montrer ; celle de la période attend les deux dates
const visibleErrors = computed(
  () =>
    Object.fromEntries(
      FIELD_NAMES.map((field) => {
        const shown = field === 'period' ? revealed.startDate && revealed.endDate : revealed[field]
        return [field, shown ? errors.value[field] : '']
      }),
    ) as Record<FieldName, string>,
)

const errorList = computed(() =>
  FIELD_NAMES.filter((field) => errors.value[field]).map((field) => ({
    field,
    ...FIELDS[field],
    message: errors.value[field],
  })),
)

// Objet envoyé à l'API (mêmes noms que le DTO PHP CreateAbsenceRequest).
// RG-DEM-07 : aucun identifiant d'utilisateur, le serveur utilise la session.
// null tant que le type n'est pas un entier positif ou qu'une erreur subsiste.
const absenceRequest = computed<CreateAbsenceRequest | null>(() => {
  const typeId = absenceTypeId.value

  if (typeof typeId !== 'number' || !Number.isInteger(typeId) || typeId <= 0) return null
  if (Object.values(errors.value).some(Boolean)) return null

  return {
    absenceTypeId: typeId,
    startDate: startDate.value,
    endDate: endDate.value,
    comment: comment.value.trim() || null,
  }
})

/* ---------------------------------------------------------------- Watchers */

// L'erreur apparaît après une pause dans la saisie, puis se met à jour en direct
function revealLater(field: FieldName) {
  modified[field] = true
  clearTimeout(timers[field])
  timers[field] = setTimeout(() => {
    revealed[field] = true
  }, TYPING_DELAY_MS)
}

for (const field of DATE_FIELDS) {
  watch(
    () => form[field],
    (value) => {
      badInput[field] = false
      revealLater(field)
      // Date effacée (nouvelle sélection) : on attend avant de la réclamer
      if (!value) {
        clearTimeout(timers[field])
        revealed[field] = false
      }
    },
  )
}

watch(
  () => form.comment,
  () => revealLater('comment'),
)

// Champ à choix : affichage immédiat
watch(
  () => form.absenceTypeId,
  () => {
    revealed.type = true
  },
)

// Toute modification rend les anciens messages de résultat obsolètes
watch(form, () => {
  messageErreur.value = ''
  statusMessage.value = ''
})

function clearTimers() {
  Object.values(timers).forEach((timer) => clearTimeout(timer))
}

onBeforeUnmount(clearTimers)

/* ----------------------------------------------------------------- Actions */

function revealNow(field: FieldName) {
  clearTimeout(timers[field])
  revealed[field] = true
}

// En quittant un champ modifié : affichage immédiat et annonce vocale
function handleBlur(field: DateField | 'comment') {
  if (!modified[field]) return

  revealNow(field)
  const ownError = errors.value[field]
  const message = ownError || (field === 'comment' ? '' : visibleErrors.value.period)
  const label = ownError ? FIELDS[field].label : FIELDS.period.label
  announcement.value = message ? `${label}, erreur : ${message}` : ''
}

function handleDateBlur(field: DateField, event: FocusEvent) {
  badInput[field] = (event.target as HTMLInputElement).validity.badInput
  if (badInput[field]) modified[field] = true
  handleBlur(field)
}

// Période choisie dans le calendrier : les erreurs s'affichent tout de suite
async function handlePeriodSelected() {
  await nextTick()
  DATE_FIELDS.forEach(revealNow)
  const message = periodError.value || startDateError.value
  announcement.value = message ? `Période, erreur : ${message}` : ''
}

function focusField(inputId: string) {
  const input = document.getElementById(inputId)
  input?.scrollIntoView({ block: 'center' })
  input?.focus({ preventScroll: true })
}

// Récupère les types d'absence pour remplir la liste déroulante
async function loadAbsenceTypes() {
  typesLoading.value = true
  typesError.value = ''
  try {
    const { data } = await api.get('/api/absence_types')
    absenceTypes.value = normalizeAbsenceTypes(data)
  } catch (error) {
    const statut = axios.isAxiosError(error) ? error.response?.status : undefined
    typesError.value =
      statut === undefined
        ? 'Impossible de joindre le serveur pour charger les types d’absence.'
        : 'Les types d’absence n’ont pas pu être chargés.'
  } finally {
    typesLoading.value = false
  }
}

onMounted(loadAbsenceTypes)

// Remet le formulaire à son état de départ, prêt pour une nouvelle demande
async function resetForm() {
  absenceTypeId.value = null
  startDate.value = ''
  endDate.value = ''
  comment.value = ''
  badInput.startDate = false
  badInput.endDate = false

  // Les watchers réagissent à cette remise à zéro : on attend qu'ils aient fini,
  // puis on annule leurs effets
  await nextTick()
  clearTimers()
  FIELD_NAMES.forEach((field) => {
    revealed[field] = false
    modified[field] = false
  })
}

async function handleSubmit() {
  if (etat.value === 'envoi') return // envoi déjà en cours

  today.value = todayDate() // la page a pu rester ouverte après minuit
  badInput.startDate = startInput.value?.validity.badInput ?? false
  badInput.endDate = endInput.value?.validity.badInput ?? false
  clearTimers()
  FIELD_NAMES.forEach(revealNow)
  submitAttempted.value = true
  announcement.value = ''
  messageErreur.value = ''
  statusMessage.value = ''
  await nextTick()

  // absenceRequest vaut null tant qu'un champ est invalide : rien n'est envoyé
  const request = absenceRequest.value
  if (errorList.value.length > 0 || request === null) {
    errorSummary.value?.focus()
    etat.value = 'erreur'
    return
  }

  etat.value = 'envoi'
  try {
    await api.post('/api/absences', request)
    etat.value = 'succes'
    // Envoi valide : le résumé ne réapparaîtra qu'après un nouvel envoi invalide
    submitAttempted.value = false
    await resetForm()
    statusMessage.value = 'Votre demande d’absence a bien été envoyée. Elle est en attente de validation.'
  } catch (error) {
    etat.value = 'erreur'
    const statut = axios.isAxiosError(error) ? error.response?.status : undefined

    if (statut === 409) {
      messageErreur.value = 'Cette période chevauche une de vos demandes existantes.'
    } else if (statut === 400 || statut === 422) {
      messageErreur.value = 'Certaines informations sont invalides. Vérifiez le formulaire.'
    } else if (statut === undefined) {
      messageErreur.value = 'Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.'
    } else {
      messageErreur.value = 'Une erreur est survenue. Réessayez dans quelques instants.'
    }
  }
}

/* ------------------------------------------------------------------ Styles */

// Contour de focus épais et identique sur tous les éléments interactifs
const focusClasses =
  'focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-blue-800'

// En erreur, la bordure change de couleur ET d'épaisseur
function controlClasses(...fields: FieldName[]) {
  const invalid = fields.some((field) => visibleErrors.value[field])
  return [
    'mt-2 block min-h-12 w-full rounded-md bg-white px-3 py-2 text-lg text-slate-900',
    focusClasses,
    invalid ? 'border-4 border-red-900' : 'border-2 border-slate-700',
  ]
}
</script>

<template>
  <main class="min-h-screen bg-slate-50 py-8 text-base leading-relaxed text-slate-900 scheme-light sm:px-4">
    <div
      class="mx-auto max-w-2xl border-y-2 border-slate-700 bg-white px-1.5 py-5 sm:rounded-lg sm:border-2 sm:p-8"
    >
      <h1 id="page-title" class="text-3xl font-bold">Demander une absence</h1>
      <p id="page-intro" class="mt-2 text-slate-700">
        La demande est faite à votre nom et sera « en attente » de validation. Chaque champ précise
        s’il est obligatoire ou facultatif.
      </p>

      <!-- Résumé des erreurs : reçoit le focus après un envoi invalide -->
      <div
        v-if="submitAttempted && errorList.length > 0"
        ref="errorSummary"
        role="group"
        tabindex="-1"
        aria-labelledby="error-summary-title"
        :class="['mt-6 rounded-md border-4 border-red-900 bg-red-50 p-4', focusClasses]"
      >
        <h2 id="error-summary-title" class="text-xl font-bold text-red-900">
          {{ errorList.length > 1 ? `${errorList.length} erreurs à corriger` : '1 erreur à corriger' }}
        </h2>
        <ul class="mt-2 list-disc space-y-1 pl-6 text-red-900">
          <li v-for="error in errorList" :key="error.field">
            <a
              :href="`#${error.inputId}`"
              :class="['font-semibold underline underline-offset-4 hover:decoration-4', focusClasses]"
              @click.prevent="focusField(error.inputId)"
            >
              {{ error.label }} : {{ error.message }}
            </a>
          </li>
        </ul>
      </div>

      <!-- Refus de l'API : la zone est toujours présente pour que l'alerte soit annoncée -->
      <div role="alert">
        <p
          v-if="messageErreur"
          class="mt-6 rounded-md border-4 border-red-900 bg-red-50 p-4 font-semibold text-red-900"
        >
          Erreur : {{ messageErreur }}
        </p>
      </div>

      <form
        id="absence-request-form"
        name="absence-request"
        method="post"
        novalidate
        aria-labelledby="page-title"
        aria-describedby="page-intro"
        class="mt-8 space-y-8"
        @submit.prevent="handleSubmit"
      >
        <div>
          <label for="absence-type" class="block font-semibold">
            Type d’absence (obligatoire)
          </label>
          <p id="absence-type-hint" class="text-slate-700">
            <template v-if="selectedType">
              {{ selectedType.description }}
              {{
                selectedType.deducts_balance
                  ? 'Ce type est décompté de votre solde.'
                  : 'Ce type n’est pas décompté de votre solde.'
              }}
            </template>
            <template v-else>Seuls les types actifs sont proposés.</template>
          </p>
          <select
            id="absence-type"
            v-model="absenceTypeId"
            name="absence_type_id"
            required
            :disabled="typesLoading"
            :aria-busy="typesLoading"
            :class="controlClasses('type')"
            :aria-invalid="Boolean(visibleErrors.type)"
            aria-describedby="absence-type-hint absence-type-error"
          >
            <option :value="null" disabled>
              {{ typesLoading ? 'Chargement des types…' : 'Choisissez un type' }}
            </option>
            <option
              v-for="type in activeTypes"
              :key="type.id_absence_type"
              :value="type.id_absence_type"
            >
              {{ type.label }}
            </option>
          </select>
          <FieldError id="absence-type-error" :message="visibleErrors.type" />

          <!-- Échec du chargement : message annoncé + possibilité de réessayer -->
          <div role="alert">
            <p v-if="typesError" class="mt-2 font-semibold text-red-900">
              Erreur : {{ typesError }}
              <button
                type="button"
                :class="['ml-2 cursor-pointer underline underline-offset-4', focusClasses]"
                @click="loadAbsenceTypes"
              >
                Réessayer
              </button>
            </p>
          </div>
        </div>

        <fieldset class="min-w-0">
          <legend class="mb-2 text-xl font-bold">Période</legend>
          <p class="text-slate-700">Saisissez les dates ou choisissez-les dans le calendrier.</p>

          <div class="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label for="start-date" class="block font-semibold">
                Date de début (obligatoire)
              </label>
              <p id="start-date-hint" class="text-slate-700">Jour, mois, année.</p>
              <input
                id="start-date"
                ref="startInput"
                v-model="startDate"
                type="date"
                name="start_date"
                required
                :min="today"
                :class="controlClasses('startDate', 'period')"
                :aria-invalid="Boolean(visibleErrors.startDate || visibleErrors.period)"
                aria-describedby="start-date-hint start-date-error period-error"
                @blur="handleDateBlur('startDate', $event)"
              />
              <FieldError id="start-date-error" :message="visibleErrors.startDate" />
            </div>

            <div>
              <label for="end-date" class="block font-semibold">Date de fin (obligatoire)</label>
              <p id="end-date-hint" class="text-slate-700">Jour, mois, année.</p>
              <input
                id="end-date"
                ref="endInput"
                v-model="endDate"
                type="date"
                name="end_date"
                required
                :min="form.startDate || today"
                :class="controlClasses('endDate', 'period')"
                :aria-invalid="Boolean(visibleErrors.endDate || visibleErrors.period)"
                aria-describedby="end-date-hint end-date-error period-error"
                @blur="handleDateBlur('endDate', $event)"
              />
              <FieldError id="end-date-error" :message="visibleErrors.endDate" />
            </div>
          </div>

          <DateRangeCalendar
            v-model:start="startDate"
            v-model:end="endDate"
            :today="today"
            :absences="myAbsences"
            class="mt-6"
            @complete="handlePeriodSelected"
          />

          <FieldError id="period-error" :message="visibleErrors.period" />

          <div role="status">
            <p
              v-if="workingDays !== null && !periodError"
              id="period-summary"
              class="mt-4 rounded-md border-2 border-blue-900 bg-blue-50 p-4"
            >
              Du {{ formatDate(form.startDate) }} au {{ formatDate(form.endDate) }} :
              <strong>{{ workingDays }} {{ workingDays > 1 ? 'jours ouvrés' : 'jour ouvré' }}</strong>
              (estimation ; la durée officielle est calculée par le serveur).
            </p>
          </div>
        </fieldset>

        <div>
          <label for="comment" class="block font-semibold">Commentaire (facultatif)</label>
          <p id="comment-hint" class="text-slate-700">
            {{ COMMENT_MAX }} caractères au maximum. Saisis : {{ commentLength }}.
          </p>
          <textarea
            id="comment"
            v-model="comment"
            name="comment"
            rows="4"
            :class="controlClasses('comment')"
            :aria-invalid="Boolean(visibleErrors.comment)"
            aria-describedby="comment-hint comment-error"
            @blur="handleBlur('comment')"
          />
          <FieldError id="comment-error" :message="visibleErrors.comment" />
        </div>

        <button
          id="submit-absence"
          type="submit"
          :disabled="etat === 'envoi'"
          :class="[
            'min-h-12 w-full cursor-pointer rounded-md border-2 border-blue-900 bg-blue-900 px-6 py-3 text-lg font-bold text-white hover:bg-blue-950',
            focusClasses,
          ]"
          @mousedown.prevent
        >
          {{ etat === 'envoi' ? 'Envoi en cours…' : 'Envoyer la demande' }}
        </button>
      </form>

      <!-- Zones d'annonce : toujours présentes pour être détectées par les lecteurs d'écran -->
      <div role="status">
        <p
          v-if="statusMessage"
          class="mt-6 rounded-md border-4 border-blue-900 bg-blue-50 p-4 font-semibold text-slate-900"
        >
          Information : {{ statusMessage }}
        </p>
      </div>
      <p class="sr-only" aria-live="polite" aria-atomic="true">{{ announcement }}</p>
    </div>
  </main>
</template>

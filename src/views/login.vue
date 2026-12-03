<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import FieldError from '@/components/FieldError.vue'
import { useApi } from '@/composables/useApi'

/* -------------------------------------------------------------- Constantes */

const EMAIL_MAX = 100 // VARCHAR(100)
const PASSWORD_MAX = 128 // même limite qu'à la création du compte
// Pause dans la saisie avant d'afficher une erreur
const TYPING_DELAY_MS = 1500

const EMAIL_PATTERN =
  /^[\w.!#$%&'*+/=?^`{|}~-]+@[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)+$/i

// Libellé et identifiant HTML de chaque champ, dans l'ordre d'affichage
const FIELDS = {
  email: { label: 'Adresse e-mail', inputId: 'email' },
  password: { label: 'Mot de passe', inputId: 'password' },
} as const

type FieldName = keyof typeof FIELDS
const FIELD_NAMES = Object.keys(FIELDS) as FieldName[]

/* ------------------------------------------------------------------- État */

// Chaque ref reçoit la dernière valeur saisie dans son champ
const email = ref('')
const password = ref('')

// Regroupe les refs pour la validation : form.email lit et écrit email.value
const form = reactive({
  email,
  password,
})

// Données envoyées à /api/login_check
const credentials = computed(() => ({
  email: email.value.trim(),
  password: password.value,
}))

const api = useApi()
const router = useRouter()
const etat = ref<'repos' | 'envoi' | 'succes' | 'erreur'>('repos')
const messageErreur = ref('') // refus ou échec de la connexion

const showPassword = ref(false)
const submitAttempted = ref(false)
const announcement = ref('') // message lu par le lecteur d'écran quand on quitte un champ
const errorSummary = useTemplateRef<HTMLDivElement>('errorSummary')

const modified = reactive<Partial<Record<FieldName, boolean>>>({})
const revealed = reactive<Partial<Record<FieldName, boolean>>>({})
const timers: Partial<Record<FieldName, ReturnType<typeof setTimeout>>> = {}

/* ------------------------------------------------------------- Validation */

const emailError = computed(() => {
  const email = form.email.trim()

  if (!email) return 'Saisissez votre adresse e-mail.'
  if (/\s/.test(email)) return 'L’adresse e-mail ne doit pas contenir d’espace.'
  if (!email.includes('@')) {
    return 'Il manque le signe @. Exemple : prenom.nom@exemple.fr'
  }
  if (email.length > EMAIL_MAX) {
    return `L’adresse e-mail ne doit pas dépasser ${EMAIL_MAX} caractères.`
  }
  const localPart = email.slice(0, email.indexOf('@'))
  if (!EMAIL_PATTERN.test(email) || /^\.|\.$|\.\./.test(localPart)) {
    return 'Le format de l’adresse n’est pas valide. Exemple : prenom.nom@exemple.fr'
  }
  return ''
})

// À la connexion, on ne vérifie pas la complexité : c'est l'API qui juge le mot de passe
const passwordError = computed(() => {
  if (!form.password) return 'Saisissez votre mot de passe.'
  if ([...form.password].length > PASSWORD_MAX) {
    return `Le mot de passe ne doit pas dépasser ${PASSWORD_MAX} caractères.`
  }
  return ''
})

// Toutes les erreurs, affichées ou non
const errors = computed<Record<FieldName, string>>(() => ({
  email: emailError.value,
  password: passwordError.value,
}))

// Uniquement les erreurs à montrer à l'écran
const visibleErrors = computed(
  () =>
    Object.fromEntries(
      FIELD_NAMES.map((field) => [field, revealed[field] ? errors.value[field] : '']),
    ) as Record<FieldName, string>,
)

const errorList = computed(() =>
  FIELD_NAMES.filter((field) => errors.value[field]).map((field) => ({
    ...FIELDS[field],
    message: errors.value[field],
  })),
)

/* ---------------------------------------------------------------- Watchers */

// L'erreur apparaît après une pause dans la saisie, puis se met à jour en direct
for (const field of FIELD_NAMES) {
  watch(
    () => form[field],
    () => {
      modified[field] = true
      clearTimeout(timers[field])
      timers[field] = setTimeout(() => {
        revealed[field] = true
      }, TYPING_DELAY_MS)
    },
  )
}

// Toute modification rend l'ancien message d'erreur obsolète
watch(form, () => {
  messageErreur.value = ''
})

function clearTimers() {
  Object.values(timers).forEach((timer) => clearTimeout(timer))
}

onBeforeUnmount(clearTimers)

/* ----------------------------------------------------------------- Actions */

// En quittant un champ modifié : affichage immédiat et annonce vocale
function handleBlur(field: FieldName) {
  if (!modified[field]) return

  clearTimeout(timers[field])
  revealed[field] = true
  const message = errors.value[field]
  announcement.value = message ? `${FIELDS[field].label}, erreur : ${message}` : ''
}

function focusField(inputId: string) {
  const input = document.getElementById(inputId)
  input?.scrollIntoView({ block: 'center' })
  input?.focus({ preventScroll: true })
}

async function handleSubmit() {
  if (etat.value === 'envoi') return // envoi déjà en cours

  clearTimers()
  FIELD_NAMES.forEach((field) => {
    revealed[field] = true
  })
  submitAttempted.value = true
  announcement.value = ''
  messageErreur.value = ''
  await nextTick()

  if (errorList.value.length > 0) {
    errorSummary.value?.focus()
    etat.value = 'erreur'
    return
  }

  etat.value = 'envoi'
  try {
    const { data } = await api.post<{ token: string }>('/api/login_check', credentials.value)
    localStorage.setItem('token', data.token) // lu par useApi pour les requêtes suivantes
    etat.value = 'succes'
    submitAttempted.value = false
    await router.push('/')
  } catch (error) {
    etat.value = 'erreur'
    const statut = axios.isAxiosError(error) ? error.response?.status : undefined

    if (statut === 401) {
      messageErreur.value = 'Adresse e-mail ou mot de passe incorrect.'
    } else if (statut === 400) {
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
function controlClasses(field: FieldName) {
  return [
    'mt-2 block min-h-12 w-full rounded-md bg-white px-3 py-2 text-lg text-slate-900',
    focusClasses,
    visibleErrors.value[field] ? 'border-4 border-red-900' : 'border-2 border-slate-700',
  ]
}
</script>

<template>
  <main class="min-h-screen bg-slate-50 px-4 py-8 text-base leading-relaxed text-slate-900 scheme-light">
    <div class="mx-auto max-w-md rounded-lg border-2 border-slate-700 bg-white p-5 sm:p-8">
      <h1 id="page-title" class="text-3xl font-bold">Se connecter</h1>
      <p id="page-intro" class="mt-2 text-slate-700">Les deux champs sont obligatoires.</p>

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
          <li v-for="error in errorList" :key="error.inputId">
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
        id="login-form"
        name="login"
        method="post"
        novalidate
        aria-labelledby="page-title"
        aria-describedby="page-intro"
        class="mt-8 space-y-6"
        @submit.prevent="handleSubmit"
      >
        <div>
          <label for="email" class="block font-semibold">Adresse e-mail (obligatoire)</label>
          <p id="email-hint" class="text-slate-700">Exemple : prenom.nom@exemple.fr</p>
          <!-- autocomplete : le gestionnaire de mots de passe peut remplir le formulaire -->
          <input
            id="email"
            v-model="email"
            type="email"
            name="email"
            required
            autocomplete="username"
            autocapitalize="none"
            spellcheck="false"
            :class="controlClasses('email')"
            :aria-invalid="Boolean(visibleErrors.email)"
            aria-describedby="email-hint email-error"
            @blur="handleBlur('email')"
          />
          <FieldError id="email-error" :message="visibleErrors.email" />
        </div>

        <div>
          <label for="password" class="block font-semibold">Mot de passe (obligatoire)</label>
          <p id="password-hint" class="text-slate-700">Celui de votre compte.</p>
          <input
            id="password"
            v-model="password"
            :type="showPassword ? 'text' : 'password'"
            name="password"
            required
            autocomplete="current-password"
            autocapitalize="none"
            spellcheck="false"
            :class="controlClasses('password')"
            :aria-invalid="Boolean(visibleErrors.password)"
            aria-describedby="password-hint password-error"
            @blur="handleBlur('password')"
          />
          <FieldError id="password-error" :message="visibleErrors.password" />

          <!-- mousedown.prevent : le clic ne déclenche pas le blur, la mise en page ne bouge pas -->
          <button
            id="toggle-password"
            type="button"
            aria-controls="password"
            :class="[
              'mt-4 min-h-12 cursor-pointer rounded-md border-2 border-blue-900 bg-white px-4 py-2 font-semibold text-blue-900 hover:bg-blue-50',
              focusClasses,
            ]"
            @mousedown.prevent
            @click="showPassword = !showPassword"
          >
            {{ showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe' }}
          </button>
        </div>

        <button
          id="submit-login"
          type="submit"
          :disabled="etat === 'envoi'"
          :class="[
            'min-h-12 w-full cursor-pointer rounded-md border-2 border-blue-900 bg-blue-900 px-6 py-3 text-lg font-bold text-white hover:bg-blue-950',
            focusClasses,
          ]"
          @mousedown.prevent
        >
          {{ etat === 'envoi' ? 'Connexion en cours…' : 'Se connecter' }}
        </button>
      </form>

      <!-- Zone d'annonce : toujours présente pour être détectée par les lecteurs d'écran -->
      <p class="sr-only" aria-live="polite" aria-atomic="true">{{ announcement }}</p>
    </div>
  </main>
</template>

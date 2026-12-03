<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, useTemplateRef, watch } from 'vue'
import FieldError from '@/components/FieldError.vue'
import axios from 'axios'
import { useApi } from '@/composables/useApi'
/* ------------------------------------------------------------------ Types */

// Mêmes valeurs que l'enum PHP App\Enum\Role
type Role = 'ROLE_EMPLOYEE' | 'ROLE_MANAGER' | 'ROLE_HR'

interface Manager {
  iri: string // valeur envoyée à l'API, ex. '/api/users/8'
  firstname: string
  lastname: string
}

/* -------------------------------------------------------------- Constantes */

const NAME_MIN = 3 // règle de l'application, absente du script SQL
const NAME_MAX = 50 // VARCHAR(50)
const EMAIL_MAX = 100 // VARCHAR(100)
// Règles du mot de passe saisi (le VARCHAR(255) de la base contient son empreinte)
const PASSWORD_MIN = 12
const PASSWORD_MAX = 128
// Pause dans la saisie avant d'afficher une erreur
const TYPING_DELAY_MS = 1500

// Lettres (accents compris), séparées au plus par un espace, un trait d'union ou une apostrophe
const NAME_PATTERN = /^\p{L}\p{M}*(?:[ '’-]?\p{L}\p{M}*)*$/u
const EMAIL_PATTERN =
  /^[\w.!#$%&'*+/=?^`{|}~-]+@[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)+$/i

const ROLE_OPTIONS: { value: Role; id: string; label: string }[] = [
  { value: 'ROLE_EMPLOYEE', id: 'role-employee', label: 'Employé' },
  { value: 'ROLE_MANAGER', id: 'role-manager', label: 'Manager' },
  { value: 'ROLE_HR', id: 'role-hr', label: 'Ressources humaines' },
]

// Libellé et identifiant HTML de chaque champ validé, dans l'ordre d'affichage
const FIELDS = {
  firstname: { label: 'Prénom', inputId: 'firstname' },
  lastname: { label: 'Nom de famille', inputId: 'lastname' },
  email: { label: 'Adresse e-mail', inputId: 'email' },
  password: { label: 'Mot de passe', inputId: 'password' },
  passwordConfirm: { label: 'Confirmation du mot de passe', inputId: 'password-confirm' },
  role: { label: 'Rôle', inputId: 'role-employee' },
  managerId: { label: 'Responsable', inputId: 'manager-id' },
} as const

type FieldName = keyof typeof FIELDS
const FIELD_NAMES = Object.keys(FIELDS) as FieldName[]
const TYPED_FIELDS = ['firstname', 'lastname', 'email', 'password', 'passwordConfirm'] as const

/* ------------------------------------------------------------------- État */

// Chaque ref reçoit la dernière valeur saisie dans son champ
const firstname = ref('')
const lastname = ref('')
const email = ref('')
const password = ref('')
const passwordConfirm = ref('')
const role = ref<Role | ''>('')
const managerId = ref<string | null>(null) // IRI du responsable, ex. '/api/users/8'
const isActive = ref(true) // DEFAULT TRUE

// Regroupe les refs pour la validation : form.firstname lit et écrit firstname.value
const form = reactive({
  firstname,
  lastname,
  email,
  password,
  passwordConfirm,
  role,
  managerId,
  isActive,
})

// Toujours à jour : se recalcule à chaque frappe dans un champ


// Données de démonstration : à remplacer par la liste renvoyée par l'API
const managers = ref<Manager[]>([
  { iri: '/api/users/8', firstname: 'users11', lastname: 'example11' },
  { iri: '/api/users/3', firstname: 'Marie', lastname: 'Manager' },
])

// À renseigner quand l'API répond que l'adresse existe déjà (contrainte UNIQUE)
const takenEmail = ref('')

const showPassword = ref(false)
const submitAttempted = ref(false)
const announcement = ref('') // message lu par le lecteur d'écran quand on quitte un champ
const statusMessage = ref('') // résultat de l'envoi
const errorSummary = useTemplateRef<HTMLDivElement>('errorSummary')

const modified = reactive<Partial<Record<FieldName, boolean>>>({})
const revealed = reactive<Partial<Record<FieldName, boolean>>>({})
const timers: Partial<Record<FieldName, ReturnType<typeof setTimeout>>> = {}

/* ------------------------------------------------------------- Validation */

const normalizeName = (value: string) => value.trim().replace(/\s+/g, ' ').normalize('NFC')

// Compte les caractères comme la base de données (et non les unités UTF-16)
const countCharacters = (value: string) => [...value].length

function validateName(value: string, label: string): string {
  const name = normalizeName(value)
  const length = countCharacters(name)

  if (!name) return `Saisissez le ${label}.`
  if (length < NAME_MIN) {
    return `Le ${label} doit contenir au minimum ${NAME_MIN} caractères.`
  }
  if (length > NAME_MAX) {
    return `Le ${label} ne doit pas dépasser ${NAME_MAX} caractères (actuellement ${length}).`
  }
  if (!NAME_PATTERN.test(name)) {
    return `Le ${label} ne peut contenir que des lettres, des espaces, des traits d’union et des apostrophes.`
  }
  return ''
}

const firstnameError = computed(() => validateName(form.firstname, 'prénom'))
const lastnameError = computed(() => validateName(form.lastname, 'nom de famille'))

const emailError = computed(() => {
  const email = form.email.trim()
  const length = countCharacters(email)

  if (!email) return 'Saisissez l’adresse e-mail.'
  if (/\s/.test(email)) return 'L’adresse e-mail ne doit pas contenir d’espace.'
  if (!email.includes('@')) {
    return 'Il manque le signe @. Exemple : prenom.nom@exemple.fr'
  }
  if (length > EMAIL_MAX) {
    return `L’adresse e-mail ne doit pas dépasser ${EMAIL_MAX} caractères (actuellement ${length}).`
  }
  const localPart = email.slice(0, email.indexOf('@'))
  if (!EMAIL_PATTERN.test(email) || /^\.|\.$|\.\./.test(localPart)) {
    return 'Le format de l’adresse n’est pas valide. Exemple : prenom.nom@exemple.fr'
  }
  if (email.toLowerCase() === takenEmail.value.toLowerCase()) {
    return 'Un compte existe déjà avec cette adresse e-mail.'
  }
  return ''
})

const passwordRules = computed(() => [
  {
    label: `${PASSWORD_MIN} caractères au minimum`,
    met: countCharacters(form.password) >= PASSWORD_MIN,
  },
  { label: 'une lettre minuscule', met: /\p{Ll}/u.test(form.password) },
  { label: 'une lettre majuscule', met: /\p{Lu}/u.test(form.password) },
  { label: 'un chiffre', met: /\d/.test(form.password) },
  {
    label: 'un caractère spécial, par exemple ! ? @ #',
    met: /[^\p{L}\p{M}\d\s]/u.test(form.password),
  },
])

const passwordError = computed(() => {
  if (!form.password) return 'Saisissez un mot de passe.'
  if (countCharacters(form.password) > PASSWORD_MAX) {
    return `Le mot de passe ne doit pas dépasser ${PASSWORD_MAX} caractères.`
  }
  const missing = passwordRules.value.filter((rule) => !rule.met).map((rule) => rule.label)
  return missing.length ? `Il manque : ${missing.join(' ; ')}.` : ''
})

const passwordConfirmError = computed(() => {
  if (!form.passwordConfirm) return 'Saisissez le mot de passe une deuxième fois.'
  if (form.passwordConfirm !== form.password) return 'Les deux mots de passe sont différents.'
  return ''
})

const roleError = computed(() =>
  ROLE_OPTIONS.some((option) => option.value === form.role) ? '' : 'Sélectionnez un rôle.',
)

const managerError = computed(() => {
  if (form.managerId === null) return '' // manager_id accepte NULL
  return managers.value.some((manager) => manager.iri === form.managerId)
    ? ''
    : 'Sélectionnez un responsable présent dans la liste.'
})

// Toutes les erreurs, affichées ou non
const errors = computed<Record<FieldName, string>>(() => ({
  firstname: firstnameError.value,
  lastname: lastnameError.value,
  email: emailError.value,
  password: passwordError.value,
  passwordConfirm: passwordConfirmError.value,
  role: roleError.value,
  managerId: managerError.value,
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

// Champs saisis au clavier : l'erreur apparaît après une pause, puis se met à jour en direct
for (const field of TYPED_FIELDS) {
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

// Champs à choix : affichage immédiat
watch(
  () => form.role,
  () => {
    revealed.role = true
  },
)
watch(
  () => form.managerId,
  () => {
    revealed.managerId = true
  },
)

// Toute modification rend l'ancien message de résultat obsolète
watch(form, () => {
  statusMessage.value = ''
})

function clearTimers() {
  Object.values(timers).forEach((timer) => clearTimeout(timer))
}

onBeforeUnmount(clearTimers)

/* ----------------------------------------------------------------- Actions */

// En quittant un champ modifié : affichage immédiat et annonce vocale
function handleBlur(field: (typeof TYPED_FIELDS)[number]) {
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
const api= useApi()
const etat = ref<'repos'|'envoi'|'succes'|'erreur'>('repos')
const messageErreur = ref('')

// Mêmes valeurs rognées que celles contrôlées par la validation
const user = computed(() => ({
  email: email.value.trim(),
  plainPassword: password.value,
  firstname: normalizeName(firstname.value),
  lastname: normalizeName(lastname.value),
  roles: [role.value], // l'API attend un tableau, ex. ['ROLE_EMPLOYEE']
  manager: managerId.value, // '/api/users/7', ou null = aucun responsable
}))

// Remet le formulaire à son état de départ, prêt pour un nouveau compte
async function resetForm() {
  firstname.value = ''
  lastname.value = ''
  email.value = ''
  password.value = ''
  passwordConfirm.value = ''
  role.value = ''
  managerId.value = null
  isActive.value = true
  showPassword.value = false
  takenEmail.value = ''

  // Les watchers réagissent à cette remise à zéro (délais d'affichage des erreurs,
  // effacement du message) : on attend qu'ils aient fini, puis on annule leurs effets
  await nextTick()
  clearTimers()
  FIELD_NAMES.forEach((field) => {
    revealed[field] = false
    modified[field] = false
  })
}

async function handleSubmit() {
  if (etat.value === 'envoi') return // envoi déjà en cours

  clearTimers()
  FIELD_NAMES.forEach((field) => {
    revealed[field] = true
  })
  submitAttempted.value = true
  announcement.value = ''
  statusMessage.value = ''
  messageErreur.value = ''
  await nextTick()

  if (errorList.value.length > 0) {
    errorSummary.value?.focus()
    etat.value = 'erreur'
    return
  }

  etat.value = 'envoi'
  try {
    await api.post('/api/users', user.value)
    etat.value = 'succes'
    // Envoi valide : le résumé ne réapparaîtra qu'après un nouvel envoi invalide
    submitAttempted.value = false
    await resetForm()
    statusMessage.value = 'Le compte a bien été créé.'
  } catch (error) {
    etat.value = 'erreur'
    const statut = axios.isAxiosError(error) ? error.response?.status : undefined

    if (statut === 409) {
      takenEmail.value = email.value.trim() // l'erreur s'affiche aussi sous le champ e-mail
      messageErreur.value = 'Cette adresse e-mail est déjà utilisée. Utilisez une autre adresse.'
    } else if (statut === 400) {
      messageErreur.value = 'Certaines informations sont invalides. Vérifiez le formulaire.'
    } else if (statut === undefined) {
      messageErreur.value = 'Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.'
    } else {
      messageErreur.value = 'Une erreur est survenue. Réessayez dans quelques instants.'
    }

    // Une erreur de champ (409) apparaît dans le résumé : il reçoit le focus
    await nextTick()
    if (errorList.value.length > 0) errorSummary.value?.focus()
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
    <div class="mx-auto max-w-2xl rounded-lg border-2 border-slate-700 bg-white p-5 sm:p-8">
      <h1 id="page-title" class="text-3xl font-bold">Créer un utilisateur</h1>
      <p id="page-intro" class="mt-2 text-slate-700">
        Créez le compte et attribuez un rôle. Chaque champ précise s’il est obligatoire ou
        facultatif.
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

      <form
        id="create-user-form"
        name="create-user"
        method="post"
        novalidate
        aria-labelledby="page-title"
        aria-describedby="page-intro"
        class="mt-8 space-y-10"
        @submit.prevent="handleSubmit"
      >
        <!-- ============================================= Identité -->
        <fieldset class="space-y-6">
          <legend class="mb-4 text-xl font-bold">Identité</legend>

          <div>
            <label for="firstname" class="block font-semibold">Prénom (obligatoire)</label>
            <p id="firstname-hint" class="text-slate-700">
              Entre {{ NAME_MIN }} et {{ NAME_MAX }} caractères.
            </p>
            <!-- autocomplete="off" : l'administrateur saisit les données d'une autre personne -->
            <input
              id="firstname"
              v-model="firstname"
              type="text"
              name="firstname"
              required
              autocomplete="off"
              :class="controlClasses('firstname')"
              :aria-invalid="Boolean(visibleErrors.firstname)"
              aria-describedby="firstname-hint firstname-error"
              @blur="handleBlur('firstname')"
            />
            <FieldError id="firstname-error" :message="visibleErrors.firstname" />
          </div>

          <div>
            <label for="lastname" class="block font-semibold">Nom de famille (obligatoire)</label>
            <p id="lastname-hint" class="text-slate-700">
              Entre {{ NAME_MIN }} et {{ NAME_MAX }} caractères.
            </p>
            <input
              id="lastname"
              v-model="lastname"
              type="text"
              name="lastname"
              required
              autocomplete="off"
              :class="controlClasses('lastname')"
              :aria-invalid="Boolean(visibleErrors.lastname)"
              aria-describedby="lastname-hint lastname-error"
              @blur="handleBlur('lastname')"
            />
            <FieldError id="lastname-error" :message="visibleErrors.lastname" />
          </div>
        </fieldset>

        <!-- ============================================ Connexion -->
        <fieldset class="space-y-6">
          <legend class="mb-4 text-xl font-bold">Identifiants de connexion</legend>

          <div>
            <label for="email" class="block font-semibold">Adresse e-mail (obligatoire)</label>
            <p id="email-hint" class="text-slate-700">
              Exemple : prenom.nom@exemple.fr — {{ EMAIL_MAX }} caractères au maximum.
            </p>
            <input
              id="email"
              v-model="email"
              type="email"
              name="email"
              required
              autocomplete="off"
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
            <div id="password-rules" class="text-slate-700">
              <p>Il doit contenir :</p>
              <ul class="mt-1 space-y-1">
                <li v-for="rule in passwordRules" :key="rule.label" class="flex items-start gap-2">
                  <!-- Coche ou cercle vide : la forme change, pas seulement la couleur -->
                  <svg
                    aria-hidden="true"
                    focusable="false"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="3"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    :class="['mt-1 size-5 shrink-0', rule.met ? 'text-blue-900' : 'text-slate-700']"
                  >
                    <path v-if="rule.met" d="m4 12 5 5L20 6" />
                    <circle v-else cx="12" cy="12" r="7" />
                  </svg>
                  <span :class="rule.met ? 'font-semibold text-blue-900' : 'text-slate-700'">
                    {{ rule.label }}
                    <span>({{ rule.met ? 'validé' : 'à compléter' }})</span>
                  </span>
                </li>
              </ul>
            </div>
            <input
              id="password"
              v-model="password"
              :type="showPassword ? 'text' : 'password'"
              name="password"
              required
              autocomplete="new-password"
              autocapitalize="none"
              spellcheck="false"
              :class="controlClasses('password')"
              :aria-invalid="Boolean(visibleErrors.password)"
              aria-describedby="password-rules password-error"
              @blur="handleBlur('password')"
            />
            <FieldError id="password-error" :message="visibleErrors.password" />
          </div>

          <div>
            <label for="password-confirm" class="block font-semibold">
              Confirmation du mot de passe (obligatoire)
            </label>
            <p id="password-confirm-hint" class="text-slate-700">
              Saisissez le même mot de passe une deuxième fois.
            </p>
            <input
              id="password-confirm"
              v-model="passwordConfirm"
              :type="showPassword ? 'text' : 'password'"
              name="password_confirmation"
              required
              autocomplete="new-password"
              autocapitalize="none"
              spellcheck="false"
              :class="controlClasses('passwordConfirm')"
              :aria-invalid="Boolean(visibleErrors.passwordConfirm)"
              aria-describedby="password-confirm-hint password-confirm-error"
              @blur="handleBlur('passwordConfirm')"
            />
            <FieldError id="password-confirm-error" :message="visibleErrors.passwordConfirm" />
          </div>

          <!-- mousedown.prevent : le clic ne déclenche pas le blur, la mise en page ne bouge pas -->
          <button
            id="toggle-password"
            type="button"
            aria-controls="password password-confirm"
            :class="[
              'min-h-12 cursor-pointer rounded-md border-2 border-blue-900 bg-white px-4 py-2 font-semibold text-blue-900 hover:bg-blue-50',
              focusClasses,
            ]"
            @mousedown.prevent
            @click="showPassword = !showPassword"
          >
            {{ showPassword ? 'Masquer les mots de passe' : 'Afficher les mots de passe' }}
          </button>
        </fieldset>

        <!-- ====================================== Rôle et compte -->
        <fieldset class="space-y-6">
          <legend class="mb-4 text-xl font-bold">Rôle et compte</legend>

          <fieldset
            role="radiogroup"
            aria-labelledby="role-legend"
            aria-required="true"
            :aria-invalid="Boolean(visibleErrors.role)"
            aria-describedby="role-hint role-error"
          >
            <legend id="role-legend" class="font-semibold">Rôle (obligatoire)</legend>
            <p id="role-hint" class="text-slate-700">Un seul rôle par utilisateur.</p>

            <div class="mt-2 space-y-3">
              <label
                v-for="option in ROLE_OPTIONS"
                :key="option.value"
                :for="option.id"
                :class="[
                  'flex min-h-12 cursor-pointer items-center gap-3 rounded-md bg-white px-4 py-2 has-checked:bg-blue-50 has-checked:font-bold',
                  visibleErrors.role ? 'border-4 border-red-900' : 'border-2 border-slate-700',
                ]"
              >
                <input
                  :id="option.id"
                  v-model="role"
                  type="radio"
                  name="role"
                  :value="option.value"
                  required
                  aria-describedby="role-hint role-error"
                  :class="[
                    'size-6 shrink-0 cursor-pointer appearance-none rounded-full border-2 border-slate-700 bg-white checked:border-8 checked:border-blue-900 forced-colors:appearance-auto',
                    focusClasses,
                  ]"
                />
                <span>{{ option.label }}</span>
              </label>
            </div>
            <FieldError id="role-error" :message="visibleErrors.role" />
          </fieldset>

          <div>
            <label for="manager-id" class="block font-semibold">Responsable (facultatif)</label>
            <p id="manager-id-hint" class="text-slate-700">
              Personne chargée d’encadrer cet utilisateur.
            </p>
            <select
              id="manager-id"
              v-model="managerId"
              name="manager_id"
              :class="controlClasses('managerId')"
              :aria-invalid="Boolean(visibleErrors.managerId)"
              aria-describedby="manager-id-hint manager-id-error"
            >
              <option :value="null">Aucun responsable</option>
              <option v-for="manager in managers" :key="manager.iri" :value="manager.iri">
                {{ manager.firstname }} {{ manager.lastname }}
              </option>
            </select>
            <FieldError id="manager-id-error" :message="visibleErrors.managerId" />
          </div>

          
        </fieldset>

        <button
          id="submit-user"
          type="submit"
          :disabled="etat === 'envoi'"
          :class="[
            'min-h-12 w-full cursor-pointer rounded-md border-2 border-blue-900 bg-blue-900 px-6 py-3 text-lg font-bold text-white hover:bg-blue-950',
            focusClasses,
          ]"
          @mousedown.prevent
        >
          {{ etat === 'envoi' ? 'Création en cours…' : 'Créer le compte' }}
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
      <div role="alert">
        <p
          v-if="messageErreur"
          class="mt-6 rounded-md border-4 border-red-900 bg-red-50 p-4 font-semibold text-red-900"
        >
          Erreur : {{ messageErreur }}
        </p>
      </div>
      <p class="sr-only" aria-live="polite" aria-atomic="true">{{ announcement }}</p>
    </div>
  </main>
</template>

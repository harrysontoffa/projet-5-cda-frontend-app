/**
 * Tests de la page « Créer un utilisateur » (src/views/admin/admin-create-user.vue)
 *
 * Correspondance avec le tableau des cas à tester (USR-01 … USR-18) :
 *
 *  - Les cas testables côté FRONT (formulaire, validation, message affiché selon la
 *    réponse de l'API) sont écrits en vrais tests. Leur ID est dans le titre du `describe`.
 *  - Les cas qui relèvent UNIQUEMENT de l'API (hachage en base, droits des rôles,
 *    désactivation…) ne peuvent pas être prouvés depuis le front : ils sont listés en
 *    `it.todo` à la fin, à écrire côté back (PHPUnit / API Platform).
 *
 * L'API est entièrement simulée (mock de `useApi`) : aucun serveur n'est nécessaire.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import AdminCreateUser from '@/views/admin/admin-create-user.vue'

/* ============================================================================
 * 1. MOCK DE L'API
 * `vi.hoisted` : la variable doit exister avant l'exécution (hissée) de `vi.mock`.
 * ========================================================================== */
const { postMock } = vi.hoisted(() => ({ postMock: vi.fn() }))

vi.mock('@/composables/useApi', () => ({
  useApi: () => ({ post: postMock }),
}))

/* ============================================================================
 * 2. OUTILS DE TEST
 * ========================================================================== */

// Un compte valide : chaque test part de ces valeurs et ne modifie que ce qu'il vérifie.
const VALID_USER = {
  firstname: 'Jean',
  lastname: 'Dupont',
  email: 'jean.dupont@exemple.fr',
  password: 'MotDePasse!2024',
  passwordConfirm: 'MotDePasse!2024',
  role: 'role-employee', // id HTML du bouton radio
}

type Wrapper = VueWrapper

// Le composant est monté dans le document : indispensable pour tester le focus
// et `document.getElementById` utilisé par le résumé d'erreurs.
let wrapper: Wrapper

function mountPage(): Wrapper {
  wrapper = mount(AdminCreateUser, { attachTo: document.body })
  return wrapper
}

/** Remplit le formulaire. `overrides` remplace une valeur ; `null` laisse le champ vide. */
async function fillForm(overrides: Partial<Record<keyof typeof VALID_USER, string | null>> = {}) {
  const values = { ...VALID_USER, ...overrides }

  if (values.firstname !== null) await wrapper.find('#firstname').setValue(values.firstname)
  if (values.lastname !== null) await wrapper.find('#lastname').setValue(values.lastname)
  if (values.email !== null) await wrapper.find('#email').setValue(values.email)
  if (values.password !== null) await wrapper.find('#password').setValue(values.password)
  if (values.passwordConfirm !== null) {
    await wrapper.find('#password-confirm').setValue(values.passwordConfirm)
  }
  if (values.role !== null) await wrapper.find(`#${values.role}`).setValue(true)
}

/** Soumet le formulaire et attend la fin de toutes les promesses en cours. */
async function submit() {
  await wrapper.find('form').trigger('submit')
  await flushPromises()
}

/** Fabrique une vraie erreur Axios, comme celle que reçoit le composant. */
function apiError(status: number): AxiosError {
  const config = { headers: {} } as InternalAxiosRequestConfig
  const response = { status, data: {}, statusText: '', headers: {}, config } as AxiosResponse
  return new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_REQUEST', config, {}, response)
}

/** Erreur réseau : aucune réponse du serveur (donc `error.response` est undefined). */
function networkError(): AxiosError {
  return new AxiosError('Network Error', 'ERR_NETWORK')
}

/** Texte visible du résumé des erreurs (vide s'il n'est pas affiché). */
const summaryText = () => wrapper.find('[role="group"][aria-labelledby="error-summary-title"]').text()
const hasSummary = () => wrapper.find('#error-summary-title').exists()

/** Texte de la zone d'alerte (erreurs renvoyées par l'API). */
const alertText = () => wrapper.find('[role="alert"]').text()
const statusText = () => wrapper.find('[role="status"]').text()

/** Accès à l'état interne (`<script setup>`) pour forcer des valeurs impossibles via l'interface. */
const internals = () => wrapper.vm as unknown as Record<string, unknown>

/* ============================================================================
 * 3. PRÉPARATION / NETTOYAGE
 * ========================================================================== */
beforeEach(() => {
  postMock.mockReset()
  postMock.mockResolvedValue({ status: 201, data: {} }) // par défaut : l'API accepte
  // jsdom n'implémente pas scrollIntoView (appelé quand on clique sur un lien du résumé d'erreurs)
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  wrapper?.unmount() // libère les timers du composant (onBeforeUnmount)
  vi.useRealTimers()
  document.body.innerHTML = ''
})

/* ============================================================================
 * 4. LES CAS DU TABLEAU
 * ========================================================================== */

describe('USR-01 · Création d\'un compte avec un seul rôle valide', () => {
  it.each([
    ['role-employee', 'ROLE_EMPLOYEE'],
    ['role-manager', 'ROLE_MANAGER'],
    ['role-hr', 'ROLE_HR'],
  ])('envoie la bonne requête pour le rôle %s', async (radioId, expectedRole) => {
    // Arrange : formulaire entièrement valide
    mountPage()
    await fillForm({ role: radioId })

    // Act
    await submit()

    // Assert : un seul appel, vers la bonne route, avec le bon corps
    expect(postMock).toHaveBeenCalledTimes(1)
    expect(postMock).toHaveBeenCalledWith('/api/users', {
      email: 'jean.dupont@exemple.fr',
      plainPassword: 'MotDePasse!2024',
      firstname: 'Jean',
      lastname: 'Dupont',
      roles: [expectedRole], // tableau d'UN seul rôle
      manager: null, // « Aucun responsable » par défaut
    })
  })

  it('affiche le message de succès et vide le formulaire', async () => {
    mountPage()
    await fillForm()

    await submit()

    expect(statusText()).toContain('Le compte a bien été créé.')
    expect(alertText()).toBe('') // aucune erreur
    expect((wrapper.find('#firstname').element as HTMLInputElement).value).toBe('')
    expect((wrapper.find('#lastname').element as HTMLInputElement).value).toBe('')
    expect((wrapper.find('#email').element as HTMLInputElement).value).toBe('')
    expect((wrapper.find('#password').element as HTMLInputElement).value).toBe('')
    expect((wrapper.find('#password-confirm').element as HTMLInputElement).value).toBe('')
    expect((wrapper.find('#role-employee').element as HTMLInputElement).checked).toBe(false)
  })

  it('n\'affiche aucune erreur résiduelle après un succès (formulaire prêt pour un nouveau compte)', async () => {
    mountPage()
    await fillForm()

    await submit()

    expect(hasSummary()).toBe(false)
    expect(wrapper.find('#firstname').attributes('aria-invalid')).toBe('false')
    expect(wrapper.find('#email-error').text()).toBe('')
  })

  it('envoie le responsable choisi sous forme d\'IRI', async () => {
    mountPage()
    await fillForm()
    await wrapper.find('#manager-id').setValue('/api/users/3')

    await submit()

    expect(postMock.mock.calls[0]?.[1]).toMatchObject({ manager: '/api/users/3' })
  })

  it('nettoie les espaces autour du prénom, du nom et de l\'e-mail avant l\'envoi', async () => {
    mountPage()
    await fillForm({
      firstname: '  Jean   Pierre  ', // espaces multiples réduits à un seul
      lastname: '  Dupont ',
      email: '  jean.dupont@exemple.fr  ',
    })

    await submit()

    expect(postMock.mock.calls[0]?.[1]).toMatchObject({
      firstname: 'Jean Pierre',
      lastname: 'Dupont',
      email: 'jean.dupont@exemple.fr',
    })
  })
})

describe('USR-02 · Création d\'un compte avec deux rôles', () => {
  it('l\'interface n\'autorise qu\'un seul rôle : les trois choix sont des boutons radio d\'un même groupe', () => {
    mountPage()

    const radios = wrapper.findAll('input[name="role"]')
    expect(radios).toHaveLength(3)
    radios.forEach((radio) => expect(radio.attributes('type')).toBe('radio'))
    expect(wrapper.text()).toContain('Un seul rôle par utilisateur.')
  })

  it('choisir un second rôle remplace le premier (jamais deux rôles cochés)', async () => {
    mountPage()
    await wrapper.find('#role-employee').setValue(true)
    await wrapper.find('#role-manager').setValue(true)

    const checked = wrapper
      .findAll('input[name="role"]')
      .filter((radio) => (radio.element as HTMLInputElement).checked)
    expect(checked).toHaveLength(1)
    expect(checked[0]?.attributes('id')).toBe('role-manager')
  })

  it('le corps envoyé ne contient jamais plus d\'un rôle', async () => {
    mountPage()
    await fillForm({ role: 'role-employee' })
    await wrapper.find('#role-hr').setValue(true) // l'utilisateur change d'avis

    await submit()

    const body = postMock.mock.calls[0]?.[1] as { roles: string[] }
    expect(body.roles).toEqual(['ROLE_HR'])
  })

  it('si l\'API refuse quand même (400), un message clair est affiché', async () => {
    postMock.mockRejectedValueOnce(apiError(400))
    mountPage()
    await fillForm()

    await submit()

    expect(alertText()).toContain('Certaines informations sont invalides. Vérifiez le formulaire.')
    expect(statusText()).toBe('')
  })
})

describe('USR-03 · Création d\'un compte avec un rôle inconnu', () => {
  it('refuse l\'envoi quand aucun rôle n\'est sélectionné', async () => {
    mountPage()
    await fillForm({ role: null })

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(summaryText()).toContain('Rôle : Sélectionnez un rôle.')
    expect(wrapper.find('#role-error').text()).toContain('Sélectionnez un rôle.')
  })

  it('refuse un rôle absent de la liste (ex. ROLE_ADMIN) même s\'il est forcé dans l\'état', async () => {
    mountPage()
    await fillForm({ role: null })
    internals().role = 'ROLE_ADMIN' // valeur impossible à choisir dans l'interface
    await flushPromises()

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(summaryText()).toContain('Sélectionnez un rôle.')
  })

  it('affiche le message d\'erreur du rôle dès le premier clic, puis le retire une fois choisi', async () => {
    mountPage()
    await submit() // tout est vide → toutes les erreurs apparaissent
    expect(wrapper.find('#role-error').text()).toContain('Sélectionnez un rôle.')

    await wrapper.find('#role-manager').setValue(true)

    expect(wrapper.find('#role-error').text()).toBe('')
  })

  it('si l\'API rejette le rôle (400), l\'utilisateur voit le message d\'erreur de validation', async () => {
    postMock.mockRejectedValueOnce(apiError(400))
    mountPage()
    await fillForm()

    await submit()

    expect(alertText()).toContain('Certaines informations sont invalides')
  })
})

describe('USR-04 · Création d\'un compte sans e-mail', () => {
  it('bloque l\'envoi et affiche l\'erreur dans le résumé et sous le champ', async () => {
    mountPage()
    await fillForm({ email: null })

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(summaryText()).toContain('Adresse e-mail : Saisissez l’adresse e-mail.')
    expect(wrapper.find('#email-error').text()).toContain('Saisissez l’adresse e-mail.')
    expect(wrapper.find('#email').attributes('aria-invalid')).toBe('true')
  })

  it('considère un e-mail composé uniquement d\'espaces comme vide', async () => {
    mountPage()
    await fillForm({ email: '     ' })

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(wrapper.find('#email-error').text()).toContain('Saisissez l’adresse e-mail.')
  })

  it('donne le focus au résumé des erreurs et indique « 1 erreur à corriger »', async () => {
    mountPage()
    await fillForm({ email: null })

    await submit()

    expect(wrapper.find('#error-summary-title').text()).toBe('1 erreur à corriger')
    expect(document.activeElement?.getAttribute('aria-labelledby')).toBe('error-summary-title')
  })

  it('le lien du résumé renvoie le focus vers le champ e-mail', async () => {
    mountPage()
    await fillForm({ email: null })
    await submit()

    await wrapper.find('a[href="#email"]').trigger('click')

    expect(document.activeElement?.id).toBe('email')
  })
})

describe('USR-05 · Création d\'un compte avec un e-mail mal formé', () => {
  it.each([
    ['sans @', 'jean.dupontexemple.fr', 'Il manque le signe @'],
    ['sans domaine', 'jean@', 'Le format de l’adresse n’est pas valide'],
    ['sans extension', 'jean@exemple', 'Le format de l’adresse n’est pas valide'],
    ['sans partie locale', '@exemple.fr', 'Le format de l’adresse n’est pas valide'],
    ['deux points consécutifs', 'jean..dupont@exemple.fr', 'Le format de l’adresse n’est pas valide'],
    ['point au début', '.jean@exemple.fr', 'Le format de l’adresse n’est pas valide'],
    ['point à la fin de la partie locale', 'jean.@exemple.fr', 'Le format de l’adresse n’est pas valide'],
    ['avec un espace', 'jean dupont@exemple.fr', 'ne doit pas contenir d’espace'],
    ['domaine commençant par un tiret', 'jean@-exemple.fr', 'Le format de l’adresse n’est pas valide'],
  ])('refuse un e-mail %s (« %s »)', async (_cas, badEmail, expectedMessage) => {
    mountPage()
    await fillForm({ email: badEmail })

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(wrapper.find('#email-error').text()).toContain(expectedMessage)
    expect(wrapper.find('#email').attributes('aria-invalid')).toBe('true')
  })

  it('refuse un e-mail de plus de 100 caractères et indique la longueur actuelle', async () => {
    const tooLong = `${'a'.repeat(95)}@exemple.fr` // 106 caractères
    mountPage()
    await fillForm({ email: tooLong })

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(wrapper.find('#email-error').text()).toContain('100 caractères')
    expect(wrapper.find('#email-error').text()).toContain('actuellement 106')
  })

  it.each(['jean@exemple.fr', 'jean.dupont@sous.domaine.exemple.fr', 'jean+tag@exemple.fr', 'JEAN@EXEMPLE.FR'])(
    'accepte l\'e-mail valide « %s »',
    async (goodEmail) => {
      mountPage()
      await fillForm({ email: goodEmail })

      await submit()

      expect(postMock).toHaveBeenCalledTimes(1)
      expect(wrapper.find('#email-error').text()).toBe('')
    },
  )
})

describe('USR-06 · Création d\'un compte avec un e-mail déjà utilisé', () => {
  it('l\'API répond 409 : message d\'alerte + erreur sous le champ e-mail + résumé', async () => {
    postMock.mockRejectedValueOnce(apiError(409))
    mountPage()
    await fillForm()

    await submit()

    expect(alertText()).toContain('Cette adresse e-mail est déjà utilisée. Utilisez une autre adresse.')
    expect(wrapper.find('#email-error').text()).toContain('Un compte existe déjà avec cette adresse e-mail.')
    expect(summaryText()).toContain('Adresse e-mail : Un compte existe déjà avec cette adresse e-mail.')
    expect(statusText()).toBe('') // pas de faux message de succès
  })

  it('ne vide pas le formulaire : l\'administrateur peut corriger l\'e-mail', async () => {
    postMock.mockRejectedValueOnce(apiError(409))
    mountPage()
    await fillForm()

    await submit()

    expect((wrapper.find('#email').element as HTMLInputElement).value).toBe('jean.dupont@exemple.fr')
    expect((wrapper.find('#firstname').element as HTMLInputElement).value).toBe('Jean')
  })

  it('la comparaison avec l\'e-mail déjà pris ignore la casse', async () => {
    postMock.mockRejectedValueOnce(apiError(409))
    mountPage()
    await fillForm()
    await submit()

    await wrapper.find('#email').setValue('JEAN.DUPONT@EXEMPLE.FR')
    await submit()

    expect(postMock).toHaveBeenCalledTimes(1) // 2e envoi bloqué par la validation
    expect(wrapper.find('#email-error').text()).toContain('Un compte existe déjà')
  })

  it('l\'erreur disparaît dès que l\'e-mail est remplacé, et le nouvel envoi réussit', async () => {
    postMock.mockRejectedValueOnce(apiError(409))
    mountPage()
    await fillForm()
    await submit()

    await wrapper.find('#email').setValue('autre.adresse@exemple.fr')
    await submit()

    expect(postMock).toHaveBeenCalledTimes(2)
    expect(postMock.mock.calls[1]?.[1]).toMatchObject({ email: 'autre.adresse@exemple.fr' })
    expect(statusText()).toContain('Le compte a bien été créé.')
    expect(alertText()).toBe('')
  })
})

describe('USR-07 · Le mot de passe est enregistré haché', () => {
  // Le hachage est fait par l'API (PHP). Le front doit seulement envoyer le mot de
  // passe en clair UNE fois, sous la clé attendue `plainPassword`, et rien d'autre.
  it('envoie le mot de passe saisi sous la clé « plainPassword » (le hachage est fait par l\'API)', async () => {
    mountPage()
    await fillForm({ password: 'Secret!Phrase42', passwordConfirm: 'Secret!Phrase42' })

    await submit()

    const body = postMock.mock.calls[0]?.[1] as Record<string, unknown>
    expect(body.plainPassword).toBe('Secret!Phrase42')
  })

  it('n\'envoie ni clé « password » ni la confirmation', async () => {
    mountPage()
    await fillForm()

    await submit()

    const body = postMock.mock.calls[0]?.[1] as Record<string, unknown>
    expect(body).not.toHaveProperty('password')
    expect(body).not.toHaveProperty('passwordConfirm')
    expect(body).not.toHaveProperty('password_confirmation')
  })

  it('n\'applique aucun nettoyage (trim) sur le mot de passe', async () => {
    mountPage()
    await fillForm({ password: ' Secret!Phrase42 ', passwordConfirm: ' Secret!Phrase42 ' })

    await submit()

    expect((postMock.mock.calls[0]?.[1] as { plainPassword: string }).plainPassword).toBe(' Secret!Phrase42 ')
  })

  it.todo('[BACK] la colonne password en base contient une empreinte (ex. $2y$… / argon2), jamais le clair')
})

describe('USR-08 · Le mot de passe n\'est jamais renvoyé par l\'API', () => {
  it('ignore tout contenu de la réponse : même si l\'API renvoyait le mot de passe, il n\'est pas affiché', async () => {
    postMock.mockResolvedValueOnce({
      status: 201,
      data: { id: 12, email: 'jean.dupont@exemple.fr', password: '$2y$hash', plainPassword: 'MotDePasse!2024' },
    })
    mountPage()
    await fillForm()

    await submit()

    expect(wrapper.html()).not.toContain('MotDePasse!2024')
    expect(wrapper.html()).not.toContain('$2y$hash')
  })

  it('vide les champs mot de passe dès que le compte est créé', async () => {
    mountPage()
    await fillForm()

    await submit()

    expect((wrapper.find('#password').element as HTMLInputElement).value).toBe('')
    expect((wrapper.find('#password-confirm').element as HTMLInputElement).value).toBe('')
  })

  it('masque le mot de passe par défaut (type="password") et le révèle uniquement sur demande', async () => {
    mountPage()
    expect(wrapper.find('#password').attributes('type')).toBe('password')
    expect(wrapper.find('#password-confirm').attributes('type')).toBe('password')

    await wrapper.find('#toggle-password').trigger('click')
    expect(wrapper.find('#password').attributes('type')).toBe('text')
    expect(wrapper.find('#password-confirm').attributes('type')).toBe('text')
    expect(wrapper.find('#toggle-password').text()).toBe('Masquer les mots de passe')

    await wrapper.find('#toggle-password').trigger('click')
    expect(wrapper.find('#password').attributes('type')).toBe('password')
  })

  it('repasse en mode masqué après la création d\'un compte', async () => {
    mountPage()
    await fillForm()
    await wrapper.find('#toggle-password').trigger('click') // affiché

    await submit()

    expect(wrapper.find('#password').attributes('type')).toBe('password')
  })

  it.todo('[BACK] la réponse JSON de POST /api/users et GET /api/users ne contient ni « password » ni « plainPassword »')
})

describe('USR-09 · Un salarié tente de créer un compte', () => {
  // Le contrôle d'accès réel est dans l'API. Le front doit réagir proprement à un refus.
  it.each([401, 403])('si l\'API répond %i, aucun succès n\'est affiché et une erreur claire apparaît', async (status) => {
    postMock.mockRejectedValueOnce(apiError(status))
    mountPage()
    await fillForm()

    await submit()

    expect(statusText()).toBe('')
    expect(alertText()).toContain('Une erreur est survenue. Réessayez dans quelques instants.')
  })

  it('conserve la saisie après un refus (rien n\'est perdu)', async () => {
    postMock.mockRejectedValueOnce(apiError(403))
    mountPage()
    await fillForm()

    await submit()

    expect((wrapper.find('#email').element as HTMLInputElement).value).toBe('jean.dupont@exemple.fr')
  })

  it.todo('[BACK] POST /api/users avec le jeton d\'un ROLE_EMPLOYEE renvoie 403 et ne crée rien en base')
  it.todo('[FRONT/ROUTER] la route /admin/create/new_User est inaccessible à un non-admin (aucun garde de route pour l\'instant)')
})

describe('USR-14 · Désigner comme manager un compte qui n\'est pas manager', () => {
  it('la liste ne propose que des responsables connus + « Aucun responsable »', () => {
    mountPage()

    const options = wrapper.findAll('#manager-id option')
    expect(options.map((option) => option.text())).toEqual([
      'Aucun responsable',
      'users11 example11',
      'Marie Manager',
    ])
  })

  it('refuse un responsable absent de la liste (IRI forgé) et bloque l\'envoi', async () => {
    mountPage()
    await fillForm()
    internals().managerId = '/api/users/999' // valeur impossible via l'interface
    await flushPromises()

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(summaryText()).toContain('Responsable : Sélectionnez un responsable présent dans la liste.')
  })

  it('le responsable est facultatif : « Aucun responsable » est accepté (manager = null)', async () => {
    mountPage()
    await fillForm()
    await wrapper.find('#manager-id').setValue('/api/users/3')
    internals().managerId = null
    await flushPromises()

    await submit()

    expect(postMock.mock.calls[0]?.[1]).toMatchObject({ manager: null })
  })

  it('si l\'API refuse le responsable (400), un message de validation est affiché', async () => {
    postMock.mockRejectedValueOnce(apiError(400))
    mountPage()
    await fillForm()
    await wrapper.find('#manager-id').setValue('/api/users/8')

    await submit()

    expect(alertText()).toContain('Certaines informations sont invalides')
  })

  it.todo('[BACK] POST /api/users avec manager = IRI d\'un compte qui n\'a pas ROLE_MANAGER renvoie 422/400')
})

/* ============================================================================
 * 5. CAS HORS TABLEAU (utiles pour la fiabilité du formulaire)
 * ========================================================================== */

describe('Validation du prénom et du nom', () => {
  it.each([
    ['vide', '', 'Saisissez le prénom.'],
    ['trop court (2 caractères)', 'Jo', 'au minimum 3 caractères'],
    ['trop long (51 caractères)', 'a'.repeat(51), 'ne doit pas dépasser 50 caractères (actuellement 51)'],
    ['avec un chiffre', 'Jean2', 'ne peut contenir que des lettres'],
    ['avec un caractère spécial', 'Jean@', 'ne peut contenir que des lettres'],
    ['avec deux traits d\'union de suite', 'Jean--Pierre', 'ne peut contenir que des lettres'],
  ])('refuse un prénom %s', async (_cas, value, expectedMessage) => {
    mountPage()
    await fillForm({ firstname: value })

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(wrapper.find('#firstname-error').text()).toContain(expectedMessage)
  })

  it.each(['Élodie', 'Jean-Pierre', 'Marie Anne', 'O\'Brien', 'Zoë', 'Nguyễn'])(
    'accepte le nom « %s » (accents, tiret, espace, apostrophe)',
    async (name) => {
      mountPage()
      await fillForm({ lastname: name })

      await submit()

      expect(postMock).toHaveBeenCalledTimes(1)
    },
  )

  it('accepte exactement 3 et exactement 50 caractères (bornes)', async () => {
    mountPage()
    await fillForm({ firstname: 'Léa', lastname: 'a'.repeat(50) })

    await submit()

    expect(postMock).toHaveBeenCalledTimes(1)
  })

  it('le message du nom de famille utilise bien « nom de famille »', async () => {
    mountPage()
    await fillForm({ lastname: '' })

    await submit()

    expect(wrapper.find('#lastname-error').text()).toContain('Saisissez le nom de famille.')
  })
})

describe('Validation du mot de passe', () => {
  it.each([
    ['trop court', 'Ab1!', '12 caractères au minimum'],
    ['sans minuscule', 'MOTDEPASSE!2024', 'une lettre minuscule'],
    ['sans majuscule', 'motdepasse!2024', 'une lettre majuscule'],
    ['sans chiffre', 'MotDePasse!!!!', 'un chiffre'],
    ['sans caractère spécial', 'MotDePasse2024', 'un caractère spécial'],
  ])('refuse un mot de passe %s', async (_cas, password, missingRule) => {
    mountPage()
    await fillForm({ password, passwordConfirm: password })

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(wrapper.find('#password-error').text()).toContain('Il manque :')
    expect(wrapper.find('#password-error').text()).toContain(missingRule)
  })

  it('refuse un mot de passe de plus de 128 caractères', async () => {
    const tooLong = `Aa1!${'x'.repeat(130)}`
    mountPage()
    await fillForm({ password: tooLong, passwordConfirm: tooLong })

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(wrapper.find('#password-error').text()).toContain('ne doit pas dépasser 128 caractères')
  })

  it('refuse une confirmation différente', async () => {
    mountPage()
    await fillForm({ passwordConfirm: 'AutreMotDePasse!2024' })

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(wrapper.find('#password-confirm-error').text()).toContain('Les deux mots de passe sont différents.')
  })

  it('refuse une confirmation vide', async () => {
    mountPage()
    await fillForm({ passwordConfirm: null })

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(wrapper.find('#password-confirm-error').text()).toContain('Saisissez le mot de passe une deuxième fois.')
  })

  it('la liste des règles passe de « à compléter » à « validé » au fur et à mesure de la saisie', async () => {
    mountPage()
    const rules = () => wrapper.find('#password-rules').text()
    expect(rules()).not.toContain('(validé)')

    await wrapper.find('#password').setValue('MotDePasse!2024')

    expect(rules()).not.toContain('(à compléter)')
    expect(wrapper.find('#password-rules').findAll('li')).toHaveLength(5)
  })
})

describe('Résumé et affichage des erreurs', () => {
  it('formulaire entièrement vide : 6 erreurs listées, aucun appel API', async () => {
    mountPage()

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(wrapper.find('#error-summary-title').text()).toBe('6 erreurs à corriger')
    // 6 champs obligatoires sur 7 : le responsable est facultatif (null est valide)
    expect(wrapper.findAll('[aria-labelledby="error-summary-title"] li')).toHaveLength(6)
  })

  it('le résumé n\'apparaît pas avant la première tentative d\'envoi', () => {
    mountPage()

    expect(hasSummary()).toBe(false)
  })

  it('l\'erreur d\'un champ apparaît après 1,5 s de pause dans la saisie (pas avant)', async () => {
    vi.useFakeTimers()
    mountPage()

    await wrapper.find('#email').setValue('pas-un-email')
    expect(wrapper.find('#email-error').text()).toBe('') // trop tôt

    vi.advanceTimersByTime(1499)
    await flushPromises()
    expect(wrapper.find('#email-error').text()).toBe('') // toujours trop tôt

    vi.advanceTimersByTime(1)
    await flushPromises()
    expect(wrapper.find('#email-error').text()).toContain('Il manque le signe @')
  })

  it('quitter un champ modifié affiche l\'erreur immédiatement et prévient le lecteur d\'écran', async () => {
    mountPage()
    await wrapper.find('#email').setValue('pas-un-email')

    await wrapper.find('#email').trigger('blur')

    expect(wrapper.find('#email-error').text()).toContain('Il manque le signe @')
    expect(wrapper.find('[aria-live="polite"]').text()).toContain('Adresse e-mail, erreur :')
  })

  it('quitter un champ jamais modifié n\'affiche aucune erreur', async () => {
    mountPage()

    await wrapper.find('#email').trigger('blur')

    expect(wrapper.find('#email-error').text()).toBe('')
  })

  it('un message de succès disparaît dès que l\'utilisateur retape dans le formulaire', async () => {
    mountPage()
    await fillForm()
    await submit()
    expect(statusText()).toContain('Le compte a bien été créé.')

    await wrapper.find('#firstname').setValue('Paul')

    expect(statusText()).toBe('')
  })
})

describe('Réponses d\'erreur de l\'API', () => {
  it('serveur injoignable (pas de réponse) : message « Impossible de joindre le serveur »', async () => {
    postMock.mockRejectedValueOnce(networkError())
    mountPage()
    await fillForm()

    await submit()

    expect(alertText()).toContain('Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.')
    expect(statusText()).toBe('')
  })

  it('erreur 500 : message générique, formulaire conservé', async () => {
    postMock.mockRejectedValueOnce(apiError(500))
    mountPage()
    await fillForm()

    await submit()

    expect(alertText()).toContain('Une erreur est survenue. Réessayez dans quelques instants.')
    expect((wrapper.find('#email').element as HTMLInputElement).value).toBe('jean.dupont@exemple.fr')
  })

  it('après une erreur, un nouvel envoi réussi efface le message d\'erreur', async () => {
    postMock.mockRejectedValueOnce(apiError(500))
    mountPage()
    await fillForm()
    await submit()
    expect(alertText()).not.toBe('')

    await submit() // l'API répond OK cette fois

    expect(alertText()).toBe('')
    expect(statusText()).toContain('Le compte a bien été créé.')
  })
})

describe('Protection contre le double envoi', () => {
  it('pendant l\'envoi : bouton désactivé, texte « Création en cours… », un seul appel API', async () => {
    let resolvePost!: (value: unknown) => void
    postMock.mockReturnValueOnce(new Promise((resolve) => (resolvePost = resolve)))
    mountPage()
    await fillForm()

    await wrapper.find('form').trigger('submit')
    await wrapper.find('form').trigger('submit') // 2e clic pendant l'attente
    await flushPromises()

    expect(postMock).toHaveBeenCalledTimes(1)
    expect(wrapper.find('#submit-user').attributes('disabled')).toBeDefined()
    expect(wrapper.find('#submit-user').text()).toBe('Création en cours…')

    resolvePost({ status: 201, data: {} })
    await flushPromises()

    expect(wrapper.find('#submit-user').attributes('disabled')).toBeUndefined()
    expect(wrapper.find('#submit-user').text()).toBe('Créer le compte')
  })
})

/* ============================================================================
 * 6. CAS DU TABLEAU NON TESTABLES DEPUIS CE FRONT
 *    (la page ou la règle n'existe que côté API / dans une autre vue)
 * ========================================================================== */

describe('Cas à couvrir ailleurs (API ou autres pages)', () => {
  it.todo('USR-10 · [BACK] un manager qui change le rôle d\'un compte reçoit 403 (aucune vue de modification de rôle dans ce front)')
  it.todo('USR-11 · [BACK] un RH qui désactive un compte reçoit 403 (aucune vue de désactivation dans ce front)')
  it.todo('USR-12 · [FRONT+BACK] l\'admin change le rôle d\'un compte → la vue « Gestion des comptes » n\'existe pas encore')
  it.todo('USR-13 · [FRONT+BACK] l\'admin désactive un compte → la vue « Gestion des comptes » n\'existe pas encore')
  it.todo('USR-15 · [BACK] un utilisateur désigné comme son propre manager est refusé (le compte n\'a pas encore d\'id à la création)')
  it.todo('USR-16 · [FRONT+BACK] les RH consultent les données d\'un compte désactivé → vue « Demandes de tous les salariés » à tester quand elle existera')
  it.todo('USR-17 · [FRONT+BACK] l\'admin tente de se désactiver lui-même → à tester avec la vue de gestion des comptes')
  it.todo('USR-18 · [FRONT+BACK] l\'admin tente de retirer son propre rôle → à tester avec la vue de gestion des comptes')
})

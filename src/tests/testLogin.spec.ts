/**
 * Tests de la page « Se connecter » (src/views/login.vue)
 *
 * Correspondance avec le tableau des cas à tester :
 *
 *  - AUTH-01 : connexion avec des identifiants valides
 *  - AUTH-02 : connexion d'un compte désactivé
 *  - AUTH-03 : connexion avec un mauvais mot de passe
 *  - AUTH-04 : connexion avec un email inconnu
 *
 * (La capture du tableau s'arrête à AUTH-04 : ajoutez ici les cas suivants quand vous
 *  aurez la suite.)
 *
 * Le front ne décide JAMAIS si un compte est actif ou si un mot de passe est bon :
 * c'est l'API (/api/login_check) qui répond. Ces tests simulent donc les réponses de
 * l'API (200 + jeton, 401, 403, 400, 500, réseau) et vérifient CE QUE LE FRONT EN FAIT :
 * requête envoyée, jeton stocké ou non, redirection ou non, message affiché.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import Login from '@/views/login.vue'

/* ============================================================================
 * 1. MOCKS (API et routeur)
 * ========================================================================== */
const { postMock, pushMock } = vi.hoisted(() => ({ postMock: vi.fn(), pushMock: vi.fn() }))

vi.mock('@/composables/useApi', () => ({
  useApi: () => ({ post: postMock }),
}))

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: pushMock }),
}))

/* ============================================================================
 * 2. OUTILS DE TEST
 * ========================================================================== */
const VALID_LOGIN = { email: 'jean.dupont@exemple.fr', password: 'MotDePasse!2024' }
const GENERIC_REFUSAL = 'Adresse e-mail ou mot de passe incorrect.'

let wrapper: VueWrapper

function mountPage(): VueWrapper {
  // attachTo : nécessaire pour tester le focus (résumé d'erreurs, lien vers un champ)
  wrapper = mount(Login, { attachTo: document.body })
  return wrapper
}

/** `null` laisse le champ vide. */
async function fillForm(
  email: string | null = VALID_LOGIN.email,
  password: string | null = VALID_LOGIN.password,
) {
  if (email !== null) await wrapper.find('#email').setValue(email)
  if (password !== null) await wrapper.find('#password').setValue(password)
}

async function submit() {
  await wrapper.find('form').trigger('submit')
  await flushPromises()
}

/** Fabrique une vraie erreur Axios avec un code HTTP, comme celle reçue par le composant. */
function apiError(status: number): AxiosError {
  const config = { headers: {} } as InternalAxiosRequestConfig
  const response = { status, data: {}, statusText: '', headers: {}, config } as AxiosResponse
  return new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_REQUEST', config, {}, response)
}

const networkError = () => new AxiosError('Network Error', 'ERR_NETWORK')

const alertText = () => wrapper.find('[role="alert"]').text()
const hasSummary = () => wrapper.find('#error-summary-title').exists()
const summaryText = () => wrapper.find('[aria-labelledby="error-summary-title"]').text()

/* ============================================================================
 * 3. PRÉPARATION / NETTOYAGE
 * ========================================================================== */
beforeEach(() => {
  postMock.mockReset()
  pushMock.mockReset()
  pushMock.mockResolvedValue(undefined)
  postMock.mockResolvedValue({ status: 200, data: { token: 'jwt.token.exemple' } })
  localStorage.clear()
  // jsdom n'implémente pas scrollIntoView (appelé quand on clique sur un lien du résumé d'erreurs)
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  wrapper?.unmount()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

/* ============================================================================
 * 4. LES CAS DU TABLEAU
 * ========================================================================== */

describe('AUTH-01 · Connexion avec des identifiants valides', () => {
  it('envoie l\'e-mail et le mot de passe à /api/login_check', async () => {
    mountPage()
    await fillForm()

    await submit()

    expect(postMock).toHaveBeenCalledTimes(1)
    expect(postMock).toHaveBeenCalledWith('/api/login_check', {
      email: 'jean.dupont@exemple.fr',
      password: 'MotDePasse!2024',
    })
  })

  it('stocke le jeton reçu dans le localStorage (lu ensuite par useApi)', async () => {
    mountPage()
    await fillForm()

    await submit()

    expect(localStorage.getItem('token')).toBe('jwt.token.exemple')
  })

  it('redirige vers la page d\'accueil « / »', async () => {
    mountPage()
    await fillForm()

    await submit()

    expect(pushMock).toHaveBeenCalledTimes(1)
    expect(pushMock).toHaveBeenCalledWith('/')
  })

  it('n\'affiche aucune erreur après une connexion réussie', async () => {
    mountPage()
    await fillForm()

    await submit()

    expect(alertText()).toBe('')
    expect(hasSummary()).toBe(false)
  })

  it('supprime les espaces autour de l\'e-mail mais pas ceux du mot de passe', async () => {
    mountPage()
    await fillForm('  jean.dupont@exemple.fr  ', ' MotDePasse!2024 ')

    await submit()

    expect(postMock).toHaveBeenCalledWith('/api/login_check', {
      email: 'jean.dupont@exemple.fr',
      password: ' MotDePasse!2024 ',
    })
  })

  it('un mot de passe simple (sans règle de complexité) est envoyé tel quel : c\'est l\'API qui juge', async () => {
    mountPage()
    await fillForm(VALID_LOGIN.email, 'abc')

    await submit()

    expect(postMock).toHaveBeenCalledTimes(1)
  })
})

describe('AUTH-02 · Connexion d\'un compte désactivé', () => {
  // Selon la configuration de l'API, un compte désactivé reçoit 401 ou 403.
  // Dans les deux cas, le front ne doit ni stocker de jeton ni rediriger.
  it.each([401, 403])('si l\'API répond %i : aucun jeton, aucune redirection', async (status) => {
    postMock.mockRejectedValueOnce(apiError(status))
    mountPage()
    await fillForm()

    await submit()

    expect(localStorage.getItem('token')).toBeNull()
    expect(pushMock).not.toHaveBeenCalled()
    expect(alertText()).toContain('Erreur :')
  })

  it('401 : message de refus générique (ne révèle pas que le compte est désactivé)', async () => {
    postMock.mockRejectedValueOnce(apiError(401))
    mountPage()
    await fillForm()

    await submit()

    expect(alertText()).toContain(GENERIC_REFUSAL)
    expect(alertText()).not.toMatch(/désactiv/i)
  })

  it('403 : message d\'erreur générique de repli', async () => {
    postMock.mockRejectedValueOnce(apiError(403))
    mountPage()
    await fillForm()

    await submit()

    expect(alertText()).toContain('Une erreur est survenue. Réessayez dans quelques instants.')
  })

  it('ne touche pas à un ancien jeton déjà présent dans le localStorage en cas d\'échec', async () => {
    localStorage.setItem('token', 'ancien.jeton')
    postMock.mockRejectedValueOnce(apiError(403))
    mountPage()
    await fillForm()

    await submit()

    // Comportement actuel documenté : seul l'intercepteur de useApi supprime le jeton sur un 401.
    expect(localStorage.getItem('token')).toBe('ancien.jeton')
  })
})

describe('AUTH-03 · Connexion avec un mauvais mot de passe', () => {
  it('affiche « Adresse e-mail ou mot de passe incorrect. » dans la zone d\'alerte', async () => {
    postMock.mockRejectedValueOnce(apiError(401))
    mountPage()
    await fillForm(VALID_LOGIN.email, 'MauvaisMotDePasse!1')

    await submit()

    expect(alertText()).toContain(GENERIC_REFUSAL)
  })

  it('ne stocke aucun jeton et ne redirige pas', async () => {
    postMock.mockRejectedValueOnce(apiError(401))
    mountPage()
    await fillForm(VALID_LOGIN.email, 'MauvaisMotDePasse!1')

    await submit()

    expect(localStorage.getItem('token')).toBeNull()
    expect(pushMock).not.toHaveBeenCalled()
  })

  it('conserve l\'e-mail saisi et le mot de passe pour une nouvelle tentative', async () => {
    postMock.mockRejectedValueOnce(apiError(401))
    mountPage()
    await fillForm(VALID_LOGIN.email, 'MauvaisMotDePasse!1')

    await submit()

    expect((wrapper.find('#email').element as HTMLInputElement).value).toBe(VALID_LOGIN.email)
    expect((wrapper.find('#password').element as HTMLInputElement).value).toBe('MauvaisMotDePasse!1')
  })

  it('le bouton redevient utilisable après l\'échec', async () => {
    postMock.mockRejectedValueOnce(apiError(401))
    mountPage()
    await fillForm(VALID_LOGIN.email, 'MauvaisMotDePasse!1')

    await submit()

    expect(wrapper.find('#submit-login').attributes('disabled')).toBeUndefined()
    expect(wrapper.find('#submit-login').text()).toBe('Se connecter')
  })

  it('le message disparaît dès que l\'utilisateur modifie un champ', async () => {
    postMock.mockRejectedValueOnce(apiError(401))
    mountPage()
    await fillForm(VALID_LOGIN.email, 'MauvaisMotDePasse!1')
    await submit()
    expect(alertText()).toContain(GENERIC_REFUSAL)

    await wrapper.find('#password').setValue('AutreEssai!2')

    expect(alertText()).toBe('')
  })

  it('une 2e tentative avec le bon mot de passe réussit (jeton stocké, redirection)', async () => {
    postMock.mockRejectedValueOnce(apiError(401))
    mountPage()
    await fillForm(VALID_LOGIN.email, 'MauvaisMotDePasse!1')
    await submit()

    await wrapper.find('#password').setValue(VALID_LOGIN.password)
    await submit()

    expect(postMock).toHaveBeenCalledTimes(2)
    expect(localStorage.getItem('token')).toBe('jwt.token.exemple')
    expect(pushMock).toHaveBeenCalledWith('/')
    expect(alertText()).toBe('')
  })
})

describe('AUTH-04 · Connexion avec un e-mail inconnu', () => {
  it('l\'API répond 401 : même message que pour un mauvais mot de passe', async () => {
    postMock.mockRejectedValueOnce(apiError(401))
    mountPage()
    await fillForm('inconnu@exemple.fr', VALID_LOGIN.password)

    await submit()

    expect(alertText()).toContain(GENERIC_REFUSAL)
  })

  it('le message ne permet pas de savoir si c\'est l\'e-mail ou le mot de passe qui est faux', async () => {
    // 1re tentative : e-mail inconnu
    postMock.mockRejectedValueOnce(apiError(401))
    mountPage()
    await fillForm('inconnu@exemple.fr', VALID_LOGIN.password)
    await submit()
    const messageUnknownEmail = alertText()
    wrapper.unmount()

    // 2e tentative : bon e-mail, mauvais mot de passe
    postMock.mockRejectedValueOnce(apiError(401))
    mountPage()
    await fillForm(VALID_LOGIN.email, 'MauvaisMotDePasse!1')
    await submit()
    const messageWrongPassword = alertText()

    expect(messageUnknownEmail).toBe(messageWrongPassword)
    expect(messageUnknownEmail).not.toMatch(/inconnu|n'existe pas|introuvable/i)
  })

  it('ne stocke aucun jeton et ne redirige pas', async () => {
    postMock.mockRejectedValueOnce(apiError(401))
    mountPage()
    await fillForm('inconnu@exemple.fr', VALID_LOGIN.password)

    await submit()

    expect(localStorage.getItem('token')).toBeNull()
    expect(pushMock).not.toHaveBeenCalled()
  })

  it('l\'API a bien reçu l\'e-mail inconnu (le front ne le filtre pas)', async () => {
    postMock.mockRejectedValueOnce(apiError(401))
    mountPage()
    await fillForm('inconnu@exemple.fr', VALID_LOGIN.password)

    await submit()

    expect(postMock).toHaveBeenCalledWith('/api/login_check', {
      email: 'inconnu@exemple.fr',
      password: VALID_LOGIN.password,
    })
  })
})

/* ============================================================================
 * 5. CAS HORS TABLEAU : validation du formulaire avant l'envoi
 * ========================================================================== */

describe('Validation du formulaire de connexion', () => {
  it('formulaire vide : 2 erreurs listées, aucun appel API', async () => {
    mountPage()

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(wrapper.find('#error-summary-title').text()).toBe('2 erreurs à corriger')
    expect(summaryText()).toContain('Adresse e-mail : Saisissez votre adresse e-mail.')
    expect(summaryText()).toContain('Mot de passe : Saisissez votre mot de passe.')
  })

  it('e-mail renseigné, mot de passe vide : « 1 erreur à corriger »', async () => {
    mountPage()
    await fillForm(VALID_LOGIN.email, null)

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(wrapper.find('#error-summary-title').text()).toBe('1 erreur à corriger')
    expect(wrapper.find('#password-error').text()).toContain('Saisissez votre mot de passe.')
  })

  it('mot de passe renseigné, e-mail vide : l\'erreur concerne uniquement l\'e-mail', async () => {
    mountPage()
    await fillForm(null, VALID_LOGIN.password)

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(wrapper.find('#email-error').text()).toContain('Saisissez votre adresse e-mail.')
    expect(wrapper.find('#password-error').text()).toBe('')
  })

  it.each([
    ['sans @', 'jean.dupontexemple.fr', 'Il manque le signe @'],
    ['avec un espace au milieu', 'jean dupont@exemple.fr', 'ne doit pas contenir d’espace'],
    ['sans extension', 'jean@exemple', 'Le format de l’adresse n’est pas valide'],
    ['deux points consécutifs', 'jean..dupont@exemple.fr', 'Le format de l’adresse n’est pas valide'],
  ])('refuse un e-mail %s sans appeler l\'API', async (_cas, badEmail, expectedMessage) => {
    mountPage()
    await fillForm(badEmail, VALID_LOGIN.password)

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(wrapper.find('#email-error').text()).toContain(expectedMessage)
    expect(wrapper.find('#email').attributes('aria-invalid')).toBe('true')
  })

  it('refuse un e-mail de plus de 100 caractères', async () => {
    mountPage()
    await fillForm(`${'a'.repeat(95)}@exemple.fr`, VALID_LOGIN.password)

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(wrapper.find('#email-error').text()).toContain('100 caractères')
  })

  it('refuse un mot de passe de plus de 128 caractères', async () => {
    mountPage()
    await fillForm(VALID_LOGIN.email, 'a'.repeat(129))

    await submit()

    expect(postMock).not.toHaveBeenCalled()
    expect(wrapper.find('#password-error').text()).toContain('ne doit pas dépasser 128 caractères')
  })

  it('le focus est donné au résumé des erreurs après un envoi invalide', async () => {
    mountPage()

    await submit()

    expect(document.activeElement?.getAttribute('aria-labelledby')).toBe('error-summary-title')
  })

  it('cliquer sur un lien du résumé place le focus sur le champ concerné', async () => {
    mountPage()
    await submit()

    await wrapper.find('a[href="#password"]').trigger('click')

    expect(document.activeElement?.id).toBe('password')
  })

  it('le résumé n\'apparaît pas avant la première tentative d\'envoi', () => {
    mountPage()

    expect(hasSummary()).toBe(false)
  })
})

describe('Affichage progressif des erreurs', () => {
  it('l\'erreur apparaît après 1,5 s de pause dans la saisie (pas avant)', async () => {
    vi.useFakeTimers()
    mountPage()

    await wrapper.find('#email').setValue('pas-un-email')
    expect(wrapper.find('#email-error').text()).toBe('')

    vi.advanceTimersByTime(1499)
    await flushPromises()
    expect(wrapper.find('#email-error').text()).toBe('')

    vi.advanceTimersByTime(1)
    await flushPromises()
    expect(wrapper.find('#email-error').text()).toContain('Il manque le signe @')
  })

  it('quitter un champ modifié affiche l\'erreur tout de suite et prévient le lecteur d\'écran', async () => {
    mountPage()
    await wrapper.find('#email').setValue('pas-un-email')

    await wrapper.find('#email').trigger('blur')

    expect(wrapper.find('#email-error').text()).toContain('Il manque le signe @')
    expect(wrapper.find('[aria-live="polite"]').text()).toContain('Adresse e-mail, erreur :')
  })

  it('quitter un champ jamais modifié n\'affiche aucune erreur', async () => {
    mountPage()

    await wrapper.find('#password').trigger('blur')

    expect(wrapper.find('#password-error').text()).toBe('')
  })

  it('l\'erreur disparaît dès que la saisie devient valide', async () => {
    mountPage()
    await wrapper.find('#email').setValue('pas-un-email')
    await wrapper.find('#email').trigger('blur')
    expect(wrapper.find('#email-error').text()).not.toBe('')

    await wrapper.find('#email').setValue('jean@exemple.fr')

    expect(wrapper.find('#email-error').text()).toBe('')
    expect(wrapper.find('#email').attributes('aria-invalid')).toBe('false')
  })
})

/* ============================================================================
 * 6. CAS HORS TABLEAU : autres réponses de l'API et comportements du formulaire
 * ========================================================================== */

describe('Autres réponses de l\'API', () => {
  it('400 : « Certaines informations sont invalides »', async () => {
    postMock.mockRejectedValueOnce(apiError(400))
    mountPage()
    await fillForm()

    await submit()

    expect(alertText()).toContain('Certaines informations sont invalides. Vérifiez le formulaire.')
    expect(localStorage.getItem('token')).toBeNull()
  })

  it('500 : message générique', async () => {
    postMock.mockRejectedValueOnce(apiError(500))
    mountPage()
    await fillForm()

    await submit()

    expect(alertText()).toContain('Une erreur est survenue. Réessayez dans quelques instants.')
    expect(pushMock).not.toHaveBeenCalled()
  })

  it('serveur injoignable : « Impossible de joindre le serveur »', async () => {
    postMock.mockRejectedValueOnce(networkError())
    mountPage()
    await fillForm()

    await submit()

    expect(alertText()).toContain('Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.')
    expect(localStorage.getItem('token')).toBeNull()
    expect(pushMock).not.toHaveBeenCalled()
  })
})

describe('Comportements du formulaire', () => {
  it('protège contre le double envoi : un seul appel, bouton désactivé « Connexion en cours… »', async () => {
    let resolvePost!: (value: unknown) => void
    postMock.mockReturnValueOnce(new Promise((resolve) => (resolvePost = resolve)))
    mountPage()
    await fillForm()

    await wrapper.find('form').trigger('submit')
    await wrapper.find('form').trigger('submit') // 2e clic pendant l'attente
    await flushPromises()

    expect(postMock).toHaveBeenCalledTimes(1)
    expect(wrapper.find('#submit-login').attributes('disabled')).toBeDefined()
    expect(wrapper.find('#submit-login').text()).toBe('Connexion en cours…')

    resolvePost({ status: 200, data: { token: 'jwt.token.exemple' } })
    await flushPromises()

    expect(pushMock).toHaveBeenCalledTimes(1)
  })

  it('le mot de passe est masqué par défaut et se révèle avec le bouton', async () => {
    mountPage()
    expect(wrapper.find('#password').attributes('type')).toBe('password')
    expect(wrapper.find('#toggle-password').text()).toBe('Afficher le mot de passe')

    await wrapper.find('#toggle-password').trigger('click')

    expect(wrapper.find('#password').attributes('type')).toBe('text')
    expect(wrapper.find('#toggle-password').text()).toBe('Masquer le mot de passe')

    await wrapper.find('#toggle-password').trigger('click')

    expect(wrapper.find('#password').attributes('type')).toBe('password')
  })

  it('les champs ont les attributs attendus par les gestionnaires de mots de passe', () => {
    mountPage()

    expect(wrapper.find('#email').attributes('autocomplete')).toBe('username')
    expect(wrapper.find('#password').attributes('autocomplete')).toBe('current-password')
  })

  it('chaque champ est relié à son étiquette (accessibilité)', () => {
    mountPage()

    expect(wrapper.find('label[for="email"]').exists()).toBe(true)
    expect(wrapper.find('label[for="password"]').exists()).toBe(true)
  })

  it('le jeton n\'est jamais affiché dans la page', async () => {
    mountPage()
    await fillForm()

    await submit()

    expect(wrapper.html()).not.toContain('jwt.token.exemple')
  })
})

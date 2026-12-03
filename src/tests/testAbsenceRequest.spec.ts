/**
 * Tests de la page « Demander une absence » (src/views/absence-request.vue)
 * - chargement des types via GET /api/absence_types et remplissage du <select>
 * - envoi de la demande via POST /api/absences avec les données saisies
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { AxiosError } from 'axios'
import AbsenceRequest from '@/views/absence-request.vue'
import { normalizeAbsenceTypes } from '@/utils/absence'
import { addDays, todayDate } from '@/utils/dates'

const { getMock, postMock } = vi.hoisted(() => ({ getMock: vi.fn(), postMock: vi.fn() }))

vi.mock('@/composables/useApi', () => ({
  useApi: () => ({ get: getMock, post: postMock }),
}))

const TYPES = [
  { id_absence_type: 1, label: 'Congés payés', description: 'Congés annuels.', is_active: true, deducts_balance: true },
  { id_absence_type: 2, label: 'Maladie', description: null, is_active: true, deducts_balance: false },
  { id_absence_type: 3, label: 'Ancien type', description: null, is_active: false, deducts_balance: false },
]

let wrapper: VueWrapper

async function mountPage() {
  wrapper = mount(AbsenceRequest, { attachTo: document.body })
  await flushPromises() // attend la fin du chargement des types
  return wrapper
}

// Premier jour ouvré (lundi à vendredi) dans 3 mois : évite week-ends, jours fériés et demandes fictives
function workingDay(): string {
  let day = addDays(todayDate(), 90)
  while ([0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay())) day = addDays(day, 1)
  // Si c'est un jour férié fixe, on avance encore d'une semaine
  return day.endsWith('-12-25') || day.endsWith('-01-01') || day.endsWith('-05-01') ? addDays(day, 7) : day
}

beforeEach(() => {
  getMock.mockReset()
  postMock.mockReset()
  getMock.mockResolvedValue({ data: TYPES })
  postMock.mockResolvedValue({ status: 201, data: {} })
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  wrapper?.unmount()
  document.body.innerHTML = ''
})

describe('Chargement des types d\'absence', () => {
  it('appelle GET /api/absence_types au montage', async () => {
    await mountPage()

    expect(getMock).toHaveBeenCalledTimes(1)
    expect(getMock).toHaveBeenCalledWith('/api/absence_types')
  })

  it('remplit le select avec les types actifs uniquement', async () => {
    await mountPage()

    const options = wrapper.findAll('#absence-type option').map((option) => option.text())
    expect(options).toEqual(['Choisissez un type', 'Congés payés', 'Maladie'])
  })

  it('le select est désactivé et indique « Chargement… » pendant la requête', async () => {
    let resolveGet!: (value: unknown) => void
    getMock.mockReturnValueOnce(new Promise((resolve) => (resolveGet = resolve)))
    wrapper = mount(AbsenceRequest, { attachTo: document.body })
    await flushPromises()

    expect(wrapper.find('#absence-type').attributes('disabled')).toBeDefined()
    expect(wrapper.find('#absence-type option').text()).toBe('Chargement des types…')

    resolveGet({ data: TYPES })
    await flushPromises()

    expect(wrapper.find('#absence-type').attributes('disabled')).toBeUndefined()
  })

  it('si l\'API échoue : message d\'erreur, puis « Réessayer » recharge la liste', async () => {
    getMock.mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'))
    await mountPage()
    expect(wrapper.text()).toContain('Impossible de joindre le serveur pour charger les types d’absence.')

    await wrapper.find('[role="alert"] button').trigger('click')
    await flushPromises()

    expect(getMock).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).not.toContain('Impossible de joindre le serveur pour charger')
    expect(wrapper.findAll('#absence-type option')).toHaveLength(3)
  })
})

describe('normalizeAbsenceTypes', () => {
  it('accepte un tableau simple en snake_case', () => {
    expect(normalizeAbsenceTypes(TYPES)).toHaveLength(3)
  })

  it('accepte une collection API Platform en camelCase (member)', () => {
    const result = normalizeAbsenceTypes({
      member: [{ id: 5, label: 'Télétravail', description: 'x', isActive: true, deductsBalance: false }],
    })
    expect(result).toEqual([
      { id_absence_type: 5, label: 'Télétravail', description: 'x', is_active: true, deducts_balance: false },
    ])
  })

  it('accepte la clé « hydra:member » et considère actif un type sans champ is_active', () => {
    const result = normalizeAbsenceTypes({ 'hydra:member': [{ id: 7, label: 'Formation' }] })
    expect(result[0]).toMatchObject({ id_absence_type: 7, is_active: true })
  })

  it('ignore les éléments sans identifiant valide ou sans libellé, et les réponses inattendues', () => {
    expect(normalizeAbsenceTypes([{ label: 'Sans id' }, { id: 0, label: 'Id nul' }, { id: 2 }])).toEqual([])
    expect(normalizeAbsenceTypes(null)).toEqual([])
    expect(normalizeAbsenceTypes('texte')).toEqual([])
  })
})

describe('Envoi de la demande (POST /api/absences)', () => {
  it('envoie le type, les dates et le commentaire saisis', async () => {
    await mountPage()
    const day = workingDay()

    await wrapper.find('#absence-type').setValue(1)
    await wrapper.find('#start-date').setValue(day)
    await wrapper.find('#end-date').setValue(day)
    await wrapper.find('#comment').setValue('  Vacances  ')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(postMock).toHaveBeenCalledTimes(1)
    expect(postMock).toHaveBeenCalledWith('/api/absences', {
      absenceTypeId: 1, // un nombre, pas une chaîne
      startDate: day,
      endDate: day,
      comment: 'Vacances',
    })
    expect(wrapper.text()).toContain('Votre demande d’absence a bien été envoyée.')
  })

  it('envoie comment: null quand le commentaire est vide', async () => {
    await mountPage()
    const day = workingDay()

    await wrapper.find('#absence-type').setValue(2)
    await wrapper.find('#start-date').setValue(day)
    await wrapper.find('#end-date').setValue(day)
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(postMock.mock.calls[0]?.[1]).toMatchObject({ absenceTypeId: 2, comment: null })
  })

  it('n\'envoie rien tant qu\'un type n\'est pas choisi', async () => {
    await mountPage()

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(postMock).not.toHaveBeenCalled()
    expect(wrapper.find('#absence-type-error').text()).toContain('Sélectionnez un type d’absence.')
  })
})

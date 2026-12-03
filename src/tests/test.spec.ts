import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import App from '@/App.vue' // Ou le chemin vers l'un de tes composants

describe('Test de démarrage', () => {
  it('monte le composant correctement', () => {
    const wrapper = mount(App)
    expect(wrapper.exists()).toBe(true)
  })
})

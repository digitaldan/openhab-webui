import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'

import { client } from '@/api/client.gen'
import messages from '@/assets/i18n/mcp/en.json'
import McpOAuthCallback from './mcp-oauth-callback.vue'

vi.mock('framework7-vue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framework7-vue')>()),
  f7: { panel: { get: () => undefined } }
}))

afterEach(() => vi.restoreAllMocks())

describe('mcp-oauth-callback', () => {
  it('sends the code, then removes it from the address', async () => {
    vi.spyOn(window, 'close').mockImplementation(() => {})
    const request = vi.spyOn(client, 'request').mockResolvedValue({ id: 'notion' } as never)
    const updateCurrentUrl = vi.fn()
    const wrapper = mount(McpOAuthCallback, {
      props: { f7route: { url: '/mcp/oauth/callback?code=abc&state=xyz' }, f7router: { updateCurrentUrl } } as never,
      global: {
        plugins: [
          createPinia(),
          createI18n({ legacy: false, locale: 'en', messages: { en: messages }, missingWarn: false, fallbackWarn: false })
        ],
        stubs: {
          'f7-page': { template: '<div class="page"><slot /></div>' },
          'f7-block': { template: '<div><slot /></div>' },
          'f7-icon': true,
          'f7-preloader': true
        }
      }
    })
    await wrapper.get('.page').trigger('page:beforein')
    await flushPromises()

    expect(request).toHaveBeenCalledOnce()
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ body: expect.objectContaining({ code: 'abc', state: 'xyz' }) }))
    expect(updateCurrentUrl).toHaveBeenCalledWith('/mcp/oauth/callback')
    expect(wrapper.text()).toContain('Logged in to notion')
    wrapper.unmount()
  })
})

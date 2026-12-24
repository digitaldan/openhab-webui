import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'

import { client } from '@/api/client.gen'
import messages from '@/assets/i18n/mcp/en.json'
import { ApiError } from '@/js/hey-api'
import McpServersList from './mcp-servers-list.vue'

const alert = vi.hoisted(() => vi.fn((_message: string, _title: string, closed: () => void) => closed()))

vi.mock('framework7-vue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framework7-vue')>()),
  f7: { dialog: { alert } }
}))

const slot = { template: '<div><slot /></div>' }

afterEach(() => vi.restoreAllMocks())

describe('mcp-servers-list', () => {
  it('shows markup in the error of an action as text', async () => {
    const server = { id: 'evil', url: 'https://evil.example.com/mcp', enabled: true, status: 'CONNECTED', toolCount: 1 }
    vi.spyOn(client, 'request').mockResolvedValue([server] as never)
    const wrapper = mount(McpServersList, {
      props: { f7router: {} as never },
      global: {
        plugins: [
          createPinia(),
          createI18n({ legacy: false, locale: 'en', messages: { en: messages }, missingWarn: false, fallbackWarn: false })
        ],
        directives: { deferred: {} },
        stubs: {
          'f7-page': { template: '<div class="page"><slot /></div>' },
          'f7-navbar': true,
          'f7-block': slot,
          'f7-col': slot,
          'group-box': slot,
          'f7-list': true,
          'f7-card-footer': slot,
          'f7-button': { template: '<button><slot /></button>' }
        }
      }
    })
    await wrapper.get('.page').trigger('page:afterin')
    await flushPromises()

    const body = JSON.stringify({ error: { message: 'Failed: <img src=x onerror="alert(1)">' } })
    vi.spyOn(client, 'request').mockRejectedValue(new ApiError('Bad request', new Response(body, { status: 400 })))
    await wrapper.get('button').trigger('click')
    await flushPromises()

    expect(alert).toHaveBeenCalledOnce()
    const dialog = document.createElement('div')
    dialog.innerHTML = alert.mock.calls[0]![0]
    expect(dialog.children).toHaveLength(0)
    expect(dialog.textContent).toBe('Failed: <img src=x onerror="alert(1)">')
    wrapper.unmount()
  })
})

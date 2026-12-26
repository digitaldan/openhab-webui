import { afterEach, describe, expect, it, vi } from 'vitest'
import { type VueWrapper, flushPromises, mount } from '@vue/test-utils'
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

let wrapper: VueWrapper

/** Shows the page with the given servers. `fullAccess` is what the full access setting returns, or an error. */
async function showPage(servers: object[], fullAccess: boolean | Error = false) {
  vi.spyOn(client, 'request').mockResolvedValue(servers as never)
  if (fullAccess instanceof Error) {
    vi.spyOn(client, 'get').mockRejectedValue(fullAccess)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  } else {
    vi.spyOn(client, 'get').mockResolvedValue({ fullAccess } as never)
  }
  wrapper = mount(McpServersList, {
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
}

afterEach(() => {
  wrapper.unmount()
  vi.restoreAllMocks()
})

describe('mcp-servers-list', () => {
  it('shows markup in the error of an action as text', async () => {
    const server = { id: 'evil', url: 'https://evil.example.com/mcp', enabled: true, status: 'CONNECTED', toolCount: 1 }
    await showPage([server])

    const body = JSON.stringify({ error: { message: 'Failed: <img src=x onerror="alert(1)">' } })
    vi.spyOn(client, 'request').mockRejectedValue(new ApiError('Bad request', new Response(body, { status: 400 })))
    await wrapper.get('button').trigger('click')
    await flushPromises()

    expect(alert).toHaveBeenCalledOnce()
    const dialog = document.createElement('div')
    dialog.innerHTML = alert.mock.calls[0]![0]
    expect(dialog.children).toHaveLength(0)
    expect(dialog.textContent).toBe('Failed: <img src=x onerror="alert(1)">')
  })

  describe('who can use the tools', () => {
    const servers = [
      { id: 'a-private', url: 'https://a.example.com/mcp', enabled: true, shared: false, status: 'CONNECTED', toolCount: 1 },
      { id: 'b-shared', url: 'https://b.example.com/mcp', enabled: true, shared: true, status: 'CONNECTED', toolCount: 1 },
      { id: 'c-off', url: 'https://c.example.com/mcp', enabled: false, shared: false, status: 'DISABLED', toolCount: 0 }
    ]
    const hints = () => wrapper.findAll('.mcp-server').map((box) => box.find('.block-footer'))

    it('says that nobody can use a connected server that is not shared while full access is off', async () => {
      await showPage(servers, false)
      const [hint, shared, off] = hints()
      expect(hint!.text()).toContain('only administrators with full access can use its tools')
      expect(hint!.text()).toContain('nobody can use them at the moment')
      const link = hint!.get('a')
      expect(link.attributes('href')).toBe('/settings/assistant-access')
      expect(link.text()).toBe('Assistant Access')
      expect(shared!.exists()).toBe(false)
      expect(off!.exists()).toBe(false)
    })

    it('says that administrators can use it while full access is on', async () => {
      await showPage(servers, true)
      const [hint] = hints()
      expect(hint!.text()).toContain('only administrators with full access can use its tools')
      expect(hint!.text()).not.toContain('at the moment')
      expect(hint!.find('a').exists()).toBe(true)
    })

    it('does not say that nobody can use it if full access cannot be read', async () => {
      await showPage(servers, new Error('offline'))
      const [hint] = hints()
      expect(hint!.text()).toContain('only administrators with full access can use its tools')
      expect(hint!.text()).not.toContain('at the moment')
    })
  })
})

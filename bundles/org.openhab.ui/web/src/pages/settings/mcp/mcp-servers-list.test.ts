import { afterEach, describe, expect, it, vi } from 'vitest'
import { type VueWrapper, flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'

import { client } from '@/api/client.gen'
import accessMessages from '@/assets/i18n/assistant-access/en.json'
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

async function showPage(servers: object[]) {
  vi.spyOn(client, 'request').mockResolvedValue(servers as never)
  wrapper = mount(McpServersList, {
    props: { f7router: {} as never },
    global: {
      plugins: [
        createPinia(),
        createI18n({
          legacy: false,
          locale: 'en',
          messages: { en: { ...messages, ...accessMessages } },
          missingWarn: false,
          fallbackWarn: false
        })
      ],
      directives: { deferred: {} },
      stubs: {
        'f7-page': { template: '<div class="page"><slot /></div>' },
        'f7-navbar': true,
        'f7-block': slot,
        'f7-col': slot,
        'group-box': slot,
        'f7-list': slot,
        'f7-list-item': { props: ['footer'], template: '<div class="details">{{ footer }}</div>' },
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
    const server = { id: 'evil', url: 'https://evil.example.com/mcp', enabled: true, access: 'USERS', status: 'CONNECTED', toolCount: 1 }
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

  it('shows the access of each server and says if nobody can use the tools of a connected one', async () => {
    const server = (id: string, access: string, status: string) => ({ id, url: `https://${id}.example.com`, access, status, toolCount: 1 })
    await showPage([server('a', 'OFF', 'CONNECTED'), server('b', 'EVERYONE', 'CONNECTED'), server('c', 'OFF', 'DISABLED')])

    expect(wrapper.findAll('.details').map((details) => details.text())).toEqual([
      '1 tool · Access: Off',
      '1 tool · Access: Everyone',
      'Access: Off'
    ])
    const [hint, everyone, disabled] = wrapper.findAll('.mcp-server').map((box) => box.find('.block-footer'))
    expect(hint!.text()).toContain('Nobody can use its tools')
    expect(hint!.get('a').attributes('href')).toBe('/settings/assistant-access')
    expect(everyone!.exists()).toBe(false)
    expect(disabled!.exists()).toBe(false)
  })

  it('does not send the access when a server is disabled, as it may be out of date', async () => {
    await showPage([{ id: 'a', url: 'https://a.example.com', enabled: true, access: 'EVERYONE', status: 'CONNECTED', toolCount: 1 }])
    await wrapper.get('button').trigger('click')
    await flushPromises()

    const body = vi.mocked(client.request).mock.calls.find(([options]) => options.method === 'PUT')![0].body
    expect(body).toMatchObject({ enabled: false })
    expect(body).not.toHaveProperty('access')
  })
})

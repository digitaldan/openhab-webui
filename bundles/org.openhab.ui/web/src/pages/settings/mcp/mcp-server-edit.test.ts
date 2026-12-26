import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type VueWrapper, flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'

import { client } from '@/api/client.gen'
import messages from '@/assets/i18n/mcp/en.json'
import { ApiError } from '@/js/hey-api'
import type { McpServer } from '@/js/openhab/mcp'
import McpServerEdit from './mcp-server-edit.vue'

const alert = vi.hoisted(() => vi.fn((_message: string, _title: string, closed: () => void) => closed()))

vi.mock('framework7-vue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framework7-vue')>()),
  f7: { device: { desktop: false }, dialog: { alert } }
}))

const server: McpServer = {
  id: 'notion',
  url: 'https://mcp.notion.com/mcp',
  enabled: true,
  shared: false,
  alwaysConfirm: false,
  clientId: 'my-client',
  tokenSet: true,
  clientSecretSet: true,
  loggedIn: false,
  status: 'CONNECTED',
  toolCount: 1
}

const slot = { template: '<div><slot /></div>' }
const stubs = {
  'f7-page': slot,
  'f7-navbar': slot,
  'f7-block': slot,
  'f7-col': slot,
  'group-box': slot,
  'f7-list': slot,
  'f7-list-item': { template: '<div><slot /><slot name="after" /></div>' },
  'f7-accordion-content': slot,
  'f7-list-input': { props: ['label', 'info'], template: '<input :aria-label="label" :data-info="info">' },
  'f7-list-button': true,
  'f7-toggle': {
    props: ['checked'],
    template: '<button class="toggle" :data-on="String(checked)" @click="$emit(\'toggle:change\', !checked)" />'
  },
  'oh-nav-content': { template: '<button class="save" @click="$emit(\'save\')" />' }
}

let wrapper: VueWrapper

async function mountPage(props: { serverId?: string; createMode?: boolean }) {
  wrapper = mount(McpServerEdit, {
    props: { ...props, f7router: { back: vi.fn() } as never },
    global: {
      plugins: [
        createPinia(),
        createI18n({ legacy: false, locale: 'en', messages: { en: messages }, missingWarn: false, fallbackWarn: false })
      ],
      mocks: { $device: { desktop: false } },
      stubs
    }
  })
  await flushPromises()
}

const field = (label: string) => wrapper.get(`input[aria-label="${label}"]`)
const hint = () => wrapper.find('.block-footer')

/** Shows the page of the stored server. `fullAccess` is what the full access setting returns, or an error. */
async function showPage(stored: McpServer, fullAccess: boolean | Error) {
  vi.spyOn(client, 'request').mockResolvedValue(stored as never)
  if (fullAccess instanceof Error) {
    vi.spyOn(client, 'get').mockRejectedValue(fullAccess)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  } else {
    vi.spyOn(client, 'get').mockResolvedValue({ fullAccess } as never)
  }
  await mountPage({ serverId: stored.id })
  await wrapper.trigger('page:beforein')
  await flushPromises()
}

async function save() {
  await wrapper.get('button.save').trigger('click')
  await flushPromises()
}

beforeEach(() => {
  alert.mockClear()
})

afterEach(() => {
  wrapper.unmount()
  vi.restoreAllMocks()
})

describe('mcp-server-edit', () => {
  it('shows markup in an error as text', async () => {
    vi.spyOn(client, 'request').mockResolvedValue(server as never)
    await mountPage({ serverId: 'notion' })
    const body = JSON.stringify({ error: { message: 'Failed: <img src=x onerror="alert(1)">' } })
    vi.spyOn(client, 'request').mockRejectedValue(new ApiError('Bad request', new Response(body, { status: 400 })))
    await save()

    expect(alert).toHaveBeenCalledOnce()
    const dialog = document.createElement('div')
    dialog.innerHTML = alert.mock.calls[0]![0]
    expect(dialog.children).toHaveLength(0)
    expect(dialog.textContent).toBe('Failed: <img src=x onerror="alert(1)">')
  })

  it('asks for the secrets again when the address changes', async () => {
    vi.spyOn(client, 'request').mockResolvedValue(server as never)
    await mountPage({ serverId: 'notion' })
    expect(field('Access Token').attributes('placeholder')).toBe('Set, leave empty to keep it')
    expect(field('OAuth Client Secret').attributes('placeholder')).toBe('Set, leave empty to keep it')

    await field('OAuth Client ID').setValue('other-client')
    expect(field('Access Token').attributes('placeholder')).toBe('Set, leave empty to keep it')
    expect(field('OAuth Client Secret').attributes('placeholder')).toBe('Enter it again')
    expect(field('OAuth Client Secret').attributes('data-info')).toContain('will be removed')

    await field('URL').setValue('https://example.com/mcp')
    expect(field('Access Token').attributes('placeholder')).toBe('Enter it again')
    expect(field('Access Token').attributes('data-info')).toContain('will be removed')
  })

  it('does not create a server with an id that could not be edited', async () => {
    const request = vi.spyOn(client, 'request')
    await mountPage({ createMode: true })
    await field('ID').setValue('add')
    await field('URL').setValue('https://example.com/mcp')
    await save()

    expect(alert.mock.calls[0]![0]).toContain('The ID add cannot be used')
    expect(request).not.toHaveBeenCalled()
  })

  it('says that nobody can use a connected server that is not shared while full access is off', async () => {
    await showPage(server, false)
    expect(hint().text()).toContain('only administrators with full access can use its tools')
    expect(hint().text()).toContain('nobody can use them at the moment')
    const link = hint().get('a')
    expect(link.attributes('href')).toBe('/settings/assistant-access')
    expect(link.text()).toBe('Assistant Access')

    // the second switch is Shared
    await wrapper.findAll('button.toggle')[1]!.trigger('click')
    expect(hint().exists()).toBe(false)
  })

  it('says that administrators can use it while full access is on', async () => {
    await showPage(server, true)
    expect(hint().text()).toContain('only administrators with full access can use its tools')
    expect(hint().text()).not.toContain('at the moment')
  })

  it('does not say that nobody can use it if full access cannot be read', async () => {
    await showPage(server, new Error('offline'))
    expect(hint().text()).toContain('only administrators with full access can use its tools')
    expect(hint().text()).not.toContain('at the moment')
  })

  it('says nothing about a shared server or one that is not connected', async () => {
    await showPage({ ...server, shared: true }, false)
    expect(hint().exists()).toBe(false)
    wrapper.unmount()

    await showPage({ ...server, status: 'DISABLED' }, false)
    expect(hint().exists()).toBe(false)
  })
})

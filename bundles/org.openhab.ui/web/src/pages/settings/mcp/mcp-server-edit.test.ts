import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type VueWrapper, flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'

import { client } from '@/api/client.gen'
import accessMessages from '@/assets/i18n/assistant-access/en.json'
import messages from '@/assets/i18n/mcp/en.json'
import { ApiError } from '@/js/hey-api'
import type { McpServer } from '@/js/openhab/mcp'
import McpServerEdit from './mcp-server-edit.vue'

const alert = vi.hoisted(() => vi.fn((_message: string, _title: string, closed: () => void) => closed()))

vi.mock('framework7-vue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framework7-vue')>()),
  f7: { device: { desktop: false }, dialog: { alert }, toast: { create: () => ({ open: vi.fn() }) } }
}))

const server: McpServer = {
  id: 'notion',
  url: 'https://mcp.notion.com/mcp',
  enabled: true,
  access: 'OFF',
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
  'f7-list-input': {
    props: ['label', 'info', 'type', 'value'],
    template: `<select v-if="type === 'select'" :aria-label="label" :value="value"><slot /></select>
      <input v-else :aria-label="label" :data-info="info">`
  },
  'f7-list-button': { props: ['title'], template: '<button class="action">{{ title }}</button>' },
  'f7-badge': { template: '<span class="badge"><slot /></span>' },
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
        createI18n({
          legacy: false,
          locale: 'en',
          messages: { en: { ...messages, ...accessMessages } },
          missingWarn: false,
          fallbackWarn: false
        })
      ],
      mocks: { $device: { desktop: false } },
      stubs
    }
  })
  await flushPromises()
}

const field = (label: string) => wrapper.get(`input[aria-label="${label}"]`)
const hint = () => wrapper.find('.block-footer')

const access = () => wrapper.get<HTMLSelectElement>('select[aria-label="Who may use its tools"]')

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
  const actions = () => wrapper.findAll('button.action').map((button) => button.text())

  it('logs out and keeps what was entered', async () => {
    const stored = { ...server, tokenSet: false, loggedIn: true }
    const request = vi.spyOn(client, 'request').mockResolvedValue(stored as never)
    await mountPage({ serverId: 'notion' })
    expect(wrapper.get('.badge').text()).toBe('Connected')
    expect(actions()).toEqual(['Log in', 'Log out', 'dialogs.delete'])

    await access().setValue('USERS')
    request.mockResolvedValue({ ...stored, loggedIn: false, status: 'LOGIN_REQUIRED' } as never)
    await wrapper.findAll('button.action')[1]!.trigger('click')
    await flushPromises()
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ method: 'POST', url: '/mcp/servers/{id}/logout' }))
    expect(wrapper.get('.badge').text()).toBe('Login required')
    expect(actions()).toEqual(['Log in', 'dialogs.delete'])
    expect(access().element.value).toBe('USERS')
  })

  it('ignores a status that was requested before the logout', async () => {
    vi.useFakeTimers()
    try {
      const stored = { ...server, tokenSet: false, loggedIn: true }
      const request = vi.spyOn(client, 'request').mockResolvedValue(stored as never)
      await mountPage({ serverId: 'notion' })
      let answerPoll: (value: never) => void = () => {}
      request.mockImplementationOnce((async () => new Promise((resolve) => (answerPoll = resolve))) as never)
      await vi.advanceTimersByTimeAsync(5000)
      request.mockResolvedValue({ ...stored, loggedIn: false, status: 'LOGIN_REQUIRED' } as never)
      await wrapper.findAll('button.action')[1]!.trigger('click')
      await flushPromises()
      answerPoll(stored as never)
      await flushPromises()
      expect(wrapper.get('.badge').text()).toBe('Login required')
    } finally {
      vi.useRealTimers()
    }
  })

  it('updates the status until the server is deleted', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const request = vi.spyOn(client, 'request').mockResolvedValue(server as never)
      await mountPage({ serverId: 'notion' })
      request.mockResolvedValue({ ...server, status: 'ERROR' } as never)
      await vi.advanceTimersByTimeAsync(5000)
      expect(wrapper.get('.badge').text()).toBe('Error')
      request.mockRejectedValue(new ApiError('Not found', new Response('', { status: 404 })))
      await vi.advanceTimersByTimeAsync(5000)
      const calls = request.mock.calls.length
      await vi.advanceTimersByTimeAsync(10000)
      expect(request.mock.calls).toHaveLength(calls)
    } finally {
      vi.useRealTimers()
    }
  })

  it('says that changes have to be saved before a login', async () => {
    vi.spyOn(client, 'request').mockResolvedValue({ ...server, tokenSet: false, status: 'LOGIN_REQUIRED' } as never)
    await mountPage({ serverId: 'notion' })
    expect(wrapper.find('.save-first').exists()).toBe(false)
    await field('URL').setValue('https://example.com/mcp')
    await flushPromises()
    expect(wrapper.get('.save-first').text()).toContain('Save your changes')
    const open = vi.spyOn(window, 'open')
    await wrapper.findAll('button.action')[0]!.trigger('click')
    expect(open).not.toHaveBeenCalled()
  })

  it('offers no login for a server with a fixed token or a new one', async () => {
    vi.spyOn(client, 'request').mockResolvedValue(server as never)
    await mountPage({ serverId: 'notion' })
    expect(actions()).toEqual(['dialogs.delete'])
    wrapper.unmount()
    await mountPage({ createMode: true })
    expect(actions()).toEqual([])
  })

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

  it('lets only administrators use a new server unless another access is chosen', async () => {
    await mountPage({ createMode: true })
    expect(access().element.value).toBe('ADMINISTRATORS')
    expect(
      access()
        .findAll('option')
        .map((option) => option.text())
    ).toEqual(['Off', 'Everyone', 'Users', 'Administrators'])
  })

  it('says that nobody can use a connected server whose access is off, and saves another access', async () => {
    const request = vi.spyOn(client, 'request').mockResolvedValue(server as never)
    await mountPage({ serverId: 'notion' })
    expect(hint().text()).toContain('Nobody can use its tools')

    await access().setValue('USERS')
    expect(hint().exists()).toBe(false)
    await save()
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ method: 'PUT', body: expect.objectContaining({ access: 'USERS' }) }))
  })
})

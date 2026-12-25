import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type VueWrapper, flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'

import { client } from '@/api/client.gen'
import messages from '@/assets/i18n/assistant-access/en.json'
import AssistantAccess from './assistant-access.vue'

const answer = vi.hoisted(() => ({ confirm: true }))
const confirm = vi.hoisted(() =>
  vi.fn((_message: string, _title: string, ok: () => void, cancel: () => void) => (answer.confirm ? ok() : cancel()))
)

vi.mock('framework7-vue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framework7-vue')>()),
  f7: { dialog: { confirm, alert: vi.fn() } }
}))

const slot = { template: '<div><slot /><slot name="after" /></div>' }
const stubs = {
  'f7-page': { template: '<div class="page" @click.self="$emit(\'page:afterin\')"><slot /></div>' },
  'f7-navbar': slot,
  'f7-block': slot,
  'f7-block-footer': slot,
  'f7-col': slot,
  'group-box': slot,
  'f7-list': slot,
  'f7-list-item': slot,
  'f7-list-input': {
    props: ['label', 'value'],
    template: '<select :aria-label="label" :value="value" @change="$emit(\'change\', $event)"><slot /></select>'
  },
  'f7-toggle': {
    props: ['checked'],
    template: '<button class="full" :data-on="String(checked)" @click="$emit(\'toggle:change\', !checked)" />'
  },
  'oh-nav-content': true
}

let wrapper: VueWrapper
let requests: { method?: string; url: string; path?: unknown; body?: unknown }[]
let kitchenUser: string | undefined

beforeEach(async () => {
  answer.confirm = true
  confirm.mockClear()
  requests = []
  kitchenUser = 'boss'
  vi.spyOn(client, 'get').mockResolvedValue({ fullAccess: false } as never)
  vi.spyOn(client, 'put').mockImplementation((async (options: never) => {
    await Promise.resolve()
    requests.push(options)
  }) as never)
  vi.spyOn(client, 'request').mockImplementation((async (options: { method: string; url: string }) => {
    await Promise.resolve()
    if (options.method !== 'GET') return requests.push(options)
    return {
      sources: [
        { id: 'kitchen', label: 'Kitchen <b>', user: kitchenUser, available: true },
        { id: 'hall', label: 'Hall', available: true },
        { id: 'attic', label: 'Attic', user: 'gone', available: false }
      ],
      users: [
        { name: 'bob', admin: false },
        { name: 'boss', admin: true }
      ]
    }
  }) as never)
  wrapper = mount(AssistantAccess, {
    props: { f7router: {} as never },
    global: {
      plugins: [
        createPinia(),
        createI18n({ legacy: false, locale: 'en', messages: { en: messages }, missingWarn: false, fallbackWarn: false })
      ],
      stubs
    }
  })
  await wrapper.get('.page').trigger('click')
  await flushPromises()
})

afterEach(() => {
  wrapper.unmount()
  vi.restoreAllMocks()
})

async function choose(label: string, user: string) {
  await wrapper.get(`select[aria-label="${label}"]`).setValue(user)
  await flushPromises()
}

async function toggle() {
  await wrapper.get('button.full').trigger('click')
  await flushPromises()
}

describe('assistant-access', () => {
  it('names the microphones of administrators before turning on full access', async () => {
    await toggle()
    expect(confirm).toHaveBeenCalledOnce()
    expect(confirm.mock.calls[0]![0]).toContain('Kitchen &lt;b&gt;')
    expect(confirm.mock.calls[0]![0]).not.toContain('Hall')
    expect(requests).toEqual([expect.objectContaining({ body: { fullAccess: true } })])
  })

  it('does not mention microphones if none has an administrator', async () => {
    kitchenUser = undefined
    await toggle()
    expect(confirm.mock.calls[0]![0]).not.toContain('microphones')
  })

  it('changes nothing after a cancel', async () => {
    answer.confirm = false
    await toggle()
    await choose('Hall', 'boss')
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(requests).toEqual([])
    expect(wrapper.get('button.full').attributes('data-on')).toBe('false')
    expect((wrapper.get('select[aria-label="Hall"]').element as HTMLSelectElement).value).toBe('')
  })

  it('warns only when an administrator is assigned', async () => {
    await choose('Hall', 'bob')
    expect(confirm).not.toHaveBeenCalled()
    await choose('Hall', 'boss')
    expect(confirm).toHaveBeenCalledOnce()
    expect(requests).toEqual([
      expect.objectContaining({ method: 'PUT', path: { id: 'hall' }, body: 'bob' }),
      expect.objectContaining({ method: 'PUT', path: { id: 'hall' }, body: 'boss' })
    ])
  })

  it('removes the user of a microphone', async () => {
    await choose('Kitchen <b>', '')
    expect(requests).toEqual([expect.objectContaining({ method: 'DELETE', path: { id: 'kitchen' } })])
  })

  it('shows that the assigned user was deleted', () => {
    const attic = wrapper.get('select[aria-label="Attic"]')
    expect((attic.element as HTMLSelectElement).value).toBe('gone')
    expect(attic.text()).toContain('gone (deleted)')
  })
})

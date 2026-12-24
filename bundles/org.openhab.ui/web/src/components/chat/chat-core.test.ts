import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type VueWrapper, flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'

import messages from '@/assets/i18n/chat/en.json'
import { useUIOptionsStore } from '@/js/stores/useUIOptionsStore'
import ChatCore from './chat-core.vue'

const api = vi.hoisted(() => ({
  getLlmTools: vi.fn(),
  getConversationById: vi.fn(),
  interpretJson: vi.fn()
}))
const showToast = vi.hoisted(() => vi.fn())

vi.mock('@/api', () => api)
vi.mock('@/js/dialog-promises', () => ({ showToast, showConfirmDialog: vi.fn() }))
vi.mock('@/js/openhab/sse', () => ({ default: { connect: vi.fn(), close: vi.fn() } }))
vi.mock('@/js/stores/useUIOptionsStore.ts', async () => {
  const { defineStore } = await import('pinia')
  const { ref } = await import('vue')
  return {
    useUIOptionsStore: defineStore('uiOptions', () => ({
      assistExcludedLlmTools: ref<string[]>([]),
      assistShowGenericToolVisualisation: ref(true)
    }))
  }
})
vi.mock('@/js/stores/useStatesStore.ts', () => ({
  useStatesStore: () => ({ startTrackingStates: vi.fn(), stopTrackingStates: vi.fn() })
}))
vi.mock('framework7-vue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framework7-vue')>()),
  f7: { device: { desktop: false } }
}))

const slot = { template: '<div><slot /></div>' }
const tools = (...ids: string[]) => ids.map((id) => ({ id, label: id }))

let wrapper: VueWrapper

async function mountChat(excluded: string[]) {
  const pinia = createPinia()
  useUIOptionsStore(pinia).assistExcludedLlmTools = excluded
  wrapper = mount(ChatCore, {
    props: { conversationId: 'c1' },
    global: {
      plugins: [pinia, createI18n({ legacy: false, locale: 'en', messages: { en: messages }, missingWarn: false, fallbackWarn: false })],
      stubs: {
        'chat-welcome': true,
        'f7-messagebar': {
          props: ['value'],
          template: '<div><textarea :value="value" @input="$emit(\'update:value\', $event.target.value)" /><slot name="inner-end" /></div>'
        },
        'f7-link': slot,
        'f7-popover': slot,
        'f7-list': slot,
        'f7-list-item': { props: ['title'], template: '<div class="item">{{ title }}</div>' },
        'f7-toggle': true
      }
    }
  })
  await flushPromises()
}

const text = () => (wrapper.get('textarea').element as HTMLTextAreaElement).value

async function send(message: string) {
  await wrapper.get('textarea').setValue(message)
  await wrapper.get('#chat-send-button').trigger('click')
  await flushPromises()
}

beforeEach(() => {
  api.getLlmTools.mockResolvedValue(tools('a', 'b'))
  api.getConversationById.mockResolvedValue({ messages: [] })
  api.interpretJson.mockResolvedValue('')
})

afterEach(() => {
  wrapper.unmount()
  vi.clearAllMocks()
})

describe('chat-core', () => {
  it('sends the tools that were added after the page opened', async () => {
    await mountChat(['a'])
    api.getLlmTools.mockResolvedValue(tools('a', 'b', 'new'))
    await send('hello')

    expect(api.interpretJson.mock.calls[0]![0].interpretationRequest).toEqual({
      text: 'hello',
      conversationId: 'c1',
      llmTools: ['b', 'new']
    })
    expect(text()).toBe('')
  })

  it('does not send and keeps the text when the tools cannot be loaded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await mountChat(['a'])
    api.getLlmTools.mockRejectedValue(new Error('Network down'))
    await send('hello')

    expect(api.interpretJson).not.toHaveBeenCalled()
    expect(showToast).toHaveBeenCalledWith(messages['chat.toolsLoadError'])
    expect(text()).toBe('hello')

    api.getLlmTools.mockResolvedValue(tools('a', 'b'))
    await send('hello')
    expect(api.interpretJson).toHaveBeenCalledOnce()
  })

  it('sends without loading or listing the tools when none is turned off', async () => {
    await mountChat([])
    api.getLlmTools.mockClear()
    await send('hello')

    expect(api.getLlmTools).not.toHaveBeenCalled()
    expect(api.interpretJson.mock.calls[0]![0].interpretationRequest.llmTools).toBeUndefined()
  })

  it('can send again after sending failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await mountChat([])
    api.interpretJson.mockRejectedValueOnce(new Error('Failed'))
    await send('hello')
    await send('hello again')

    expect(api.interpretJson).toHaveBeenCalledTimes(2)
  })

  it('loads the tools again when the settings open', async () => {
    await mountChat([])
    api.getLlmTools.mockResolvedValue(tools('a', 'b', 'new'))
    await wrapper.get('#chat-settings-popover').trigger('popover:open')
    await flushPromises()

    expect(wrapper.findAll('.item').map((item) => item.text())).toContain('new')
  })
})

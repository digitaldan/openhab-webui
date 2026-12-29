import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type VueWrapper, mount } from '@vue/test-utils'

import AddonStoreMixin from './addon-store-mixin'

const { emit } = vi.hoisted(() => ({ emit: vi.fn() }))
vi.mock('framework7-vue', () => ({ f7: { emit } }))
vi.mock('./addon-details-sheet.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/js/dialog-promises', () => ({ showToast: vi.fn() }))

const load = vi.fn()
const get = vi.fn()
let onEvent: (event: { topic: string }) => void
let onError: () => void
// the mixin is not typed
let wrapper: VueWrapper<any>

beforeEach(() => {
  vi.useFakeTimers()
  const connect = vi.fn((_url, _ready, message, error) => {
    onEvent = message
    onError = error
    return {}
  })
  wrapper = mount(
    { mixins: [AddonStoreMixin], template: '<div />', methods: { load } },
    { global: { mocks: { $oh: { api: { get }, sse: { connect, close: vi.fn() } } } } }
  )
  wrapper.vm.startEventSource()
})

afterEach(() => {
  wrapper.unmount()
  vi.useRealTimers()
  vi.resetAllMocks()
})

describe('addon-store-mixin', () => {
  it('reloads after an add-on was installed', () => {
    onEvent({ topic: 'openhab/addons/misc-mcp/installed' })

    expect(load).toHaveBeenCalledOnce()
    expect(emit).toHaveBeenCalledExactlyOnceWith('addonChange', null)
  })

  it('reloads after a lost connection once the REST API is back', async () => {
    get.mockRejectedValueOnce('Not Found').mockResolvedValue({})

    onError()
    await vi.advanceTimersByTimeAsync(1000)
    expect(get).toHaveBeenCalledExactlyOnceWith('/rest/')
    expect(load).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1000)
    expect(load).toHaveBeenCalledOnce()
    expect(emit).toHaveBeenCalledExactlyOnceWith('addonChange', null)
  })

  it('does not reload after the page was left', async () => {
    onError()
    wrapper.vm.stopEventSource()
    await vi.advanceTimersByTimeAsync(5000)

    expect(get).not.toHaveBeenCalled()
    expect(load).not.toHaveBeenCalled()
  })

  it('does not reload when the page is left while it waits for the answer', async () => {
    let answer: (value: unknown) => void = () => {}
    get.mockReturnValue(new Promise((resolve) => (answer = resolve)))

    onError()
    await vi.advanceTimersByTimeAsync(1000)
    wrapper.vm.stopEventSource()
    answer({})
    await vi.advanceTimersByTimeAsync(5000)

    expect(load).not.toHaveBeenCalled()
    expect(emit).not.toHaveBeenCalled()
  })
})

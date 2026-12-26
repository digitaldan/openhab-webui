import { afterEach, describe, expect, it, vi } from 'vitest'
import { type VueWrapper, flushPromises, mount } from '@vue/test-utils'

import ServiceSettings from './service-settings.vue'

vi.mock('@/components/config/config-sheet.vue', () => ({ default: { template: '<form class="config" />' } }))

const slot = { template: '<div><slot /></div>' }

let wrapper: VueWrapper
let navigate: ReturnType<typeof vi.fn>
let get: ReturnType<typeof vi.fn>

function mountPage(serviceId: string, service: { id: string; configDescriptionURI: string }) {
  navigate = vi.fn()
  get = vi.fn(async (uri: string) => {
    await Promise.resolve()
    if (uri === `/rest/services/${serviceId}`) return service
    if (uri === `/rest/services/${serviceId}/config`) return { fullAccess: false }
    return { parameters: [], parameterGroups: [] }
  })
  wrapper = mount(ServiceSettings, {
    props: { serviceId, f7router: { navigate, back: vi.fn() } },
    global: {
      mocks: { $oh: { api: { get, put: vi.fn() } }, $device: { desktop: false } },
      stubs: {
        'f7-page': { template: '<div class="page"><slot /></div>' },
        'f7-navbar': true,
        'f7-block': slot,
        'f7-col': slot
      }
    }
  })
}

async function showPage() {
  await wrapper.get('.page').trigger('page:afterin')
  await flushPromises()
}

afterEach(() => wrapper.unmount())

describe('service-settings', () => {
  const assistantAccess = { id: 'org.openhab.assistantaccess', configDescriptionURI: 'system:assistantaccess' }

  it('opens the Assistant Access page instead of the settings of its service', async () => {
    mountPage('org.openhab.assistantaccess', assistantAccess)
    await showPage()

    expect(navigate).toHaveBeenCalledExactlyOnceWith('/settings/assistant-access', { reloadCurrent: true })
    expect(get).toHaveBeenCalledExactlyOnceWith('/rest/services/org.openhab.assistantaccess')
    expect(wrapper.find('.config').exists()).toBe(false)
  })

  it('goes by the service that openHAB returns for the address', async () => {
    mountPage('other/../org.openhab.assistantaccess', assistantAccess)
    await showPage()

    expect(navigate).toHaveBeenCalledExactlyOnceWith('/settings/assistant-access', { reloadCurrent: true })
    expect(get).toHaveBeenCalledOnce()
    expect(wrapper.find('.config').exists()).toBe(false)
  })

  it('waits until the page is shown, as the router can only replace it then', async () => {
    mountPage('org.openhab.assistantaccess', assistantAccess)
    await flushPromises()
    expect(navigate).not.toHaveBeenCalled()
    expect(wrapper.find('.config').exists()).toBe(false)

    await showPage()
    expect(navigate).toHaveBeenCalledOnce()
  })

  it('leaves the page alone that the user went on to meanwhile', async () => {
    mountPage('org.openhab.assistantaccess', assistantAccess)
    // both happen before the answer arrives
    void wrapper.get('.page').trigger('page:afterin')
    void wrapper.get('.page').trigger('page:beforeout')
    await flushPromises()
    expect(get).toHaveBeenCalledOnce()

    expect(navigate).not.toHaveBeenCalled()
    expect(wrapper.find('.config').exists()).toBe(false)
  })

  it('shows the settings of other services', async () => {
    mountPage('org.openhab.i18n', { id: 'org.openhab.i18n', configDescriptionURI: 'system:i18n' })
    await showPage()

    expect(navigate).not.toHaveBeenCalled()
    expect(get).toHaveBeenCalledWith('/rest/services/org.openhab.i18n/config')
    expect(wrapper.find('.config').exists()).toBe(true)
  })
})

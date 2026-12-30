import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type VueWrapper, flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'

import { client } from '@/api/client.gen'
import messages from '@/assets/i18n/assistant-access/en.json'
import mcpMessages from '@/assets/i18n/mcp/en.json'
import { useRuntimeStore } from '@/js/stores/useRuntimeStore'
import AssistantAccess from './assistant-access.vue'

const answer = vi.hoisted(() => ({ confirm: true }))
const confirm = vi.hoisted(() =>
  vi.fn((_message: string, _title: string, ok: () => void, cancel: () => void) => (answer.confirm ? ok() : cancel()))
)
const alert = vi.hoisted(() => vi.fn((_message: string, _title: string, closed: () => void) => closed()))

vi.mock('framework7-vue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framework7-vue')>()),
  f7: { dialog: { confirm, alert } }
}))

const slot = { template: '<div><slot /></div>' }
const stubs = {
  'f7-page': {
    template:
      '<div class="page" @click.self="$emit(\'page:afterin\')" @dblclick.self="$emit(\'page:beforeout\')"><slot /><slot name="fixed" /></div>'
  },
  'f7-navbar': slot,
  'f7-block': slot,
  'f7-block-footer': slot,
  'f7-col': slot,
  'f7-link': { props: ['href'], template: '<a :href="href"><slot /></a>' },
  'f7-fab': slot,
  'f7-fab-buttons': slot,
  'f7-fab-button': { props: ['label'], template: '<button>{{ label }}</button>' },
  'f7-badge': { template: '<span class="badge"><slot /></span>' },
  'group-box': { props: ['title'], template: '<section :data-title="title"><slot /></section>' },
  'f7-list': slot,
  'f7-list-item': {
    props: ['title', 'after'],
    template: `<div class="item" :data-title="title">{{ title }} <span class="after">{{ after }}</span>
      <slot name="title" /><slot /><slot name="footer" /><slot name="after" /><slot name="root-end" /></div>`
  },
  'f7-list-input': {
    props: ['label', 'value'],
    template: '<select :aria-label="label" :value="value" @change="$emit(\'change\', $event)"><slot /></select>'
  },
  'oh-nav-content': true
}

const toolGroup = (uid: string, access: string, options: object = {}) => ({
  uid,
  label: uid,
  description: `About ${uid}`,
  access,
  defaultAccess: 'OFF',
  administratorsOnly: false,
  toolAccess: false,
  tools: [],
  ...options
})
const tool = (uid: string, access?: string) => ({ uid, label: `Tool ${uid}`, effect: 'CHANGE', ...(access ? { access } : {}) })

const thingTool = (uid: string, access?: string) => ({ ...tool(uid, access), accessEditable: true })

let wrapper: VueWrapper
let requests: { method?: string; url: string; path?: unknown; body?: unknown }[]
let kitchenUser: string | undefined
let groups: ReturnType<typeof toolGroup>[]
let rules: Record<string, { editable: boolean; triggers: { id: string; type: string; configuration: object }[]; name?: string }>
let failure: Error | undefined
let loadFailure: Error | undefined
let servers: object[] | Error | undefined
const navigate = vi.fn()

async function showPage() {
  const pinia = createPinia()
  useRuntimeStore(pinia).apiEndpoints = servers ? [{ type: 'mcp', url: '/rest/mcp' }] : []
  wrapper = mount(AssistantAccess, {
    props: { f7router: { navigate } as never },
    global: {
      plugins: [
        pinia,
        createI18n({
          legacy: false,
          locale: 'en',
          messages: { en: { ...messages, ...mcpMessages } },
          missingWarn: false,
          fallbackWarn: false
        })
      ],
      stubs
    }
  })
  await wrapper.get('.page').trigger('click')
  await flushPromises()
}

beforeEach(async () => {
  answer.confirm = true
  confirm.mockClear()
  alert.mockClear()
  requests = []
  kitchenUser = 'boss'
  failure = undefined
  loadFailure = undefined
  servers = undefined
  navigate.mockClear()
  groups = [
    toolGroup('items', 'EVERYONE'),
    toolGroup('unshared-items', 'ADMINISTRATORS'),
    toolGroup('rules', 'OFF', { administratorsOnly: true, description: 'Change <i>rules</i>', tools: [tool('rule-list')] }),
    toolGroup('rule-tools', 'EVERYONE', {
      section: 'Rules as tools',
      toolAccess: true,
      tools: [tool('rule:movie', 'USERS'), tool('rule:file'), tool('rule:lost', 'OFF')]
    }),
    toolGroup('mcp.search', 'USERS', { label: 'search <b>', section: 'MCP Client' }),
    toolGroup('thing-actions.a.router', 'OFF', {
      label: 'Router',
      section: 'Thing actions',
      toolAccess: true,
      tools: [thingTool('reboot')]
    }),
    toolGroup('thing-actions.a.phone', 'USERS', {
      label: 'Phone',
      section: 'Thing actions',
      toolAccess: true,
      tools: [thingTool('send'), thingTool('delete', 'ADMINISTRATORS')]
    })
  ]
  const toolTrigger = (configuration: object) => ({ id: 'tool', type: 'core.ToolCallTrigger', configuration })
  rules = {
    movie: {
      editable: true,
      triggers: [
        { id: 'time', type: 'timer.TimeOfDayTrigger', configuration: { time: '20:00' } },
        toolTrigger({ description: 'Starts a movie', access: 'USERS' })
      ]
    },
    file: { editable: false, triggers: [toolTrigger({})] }
  }
  vi.spyOn(client, 'get').mockImplementation((async (options: { path: { ruleUID: string } }) => {
    await Promise.resolve()
    const rule = rules[options.path.ruleUID]
    if (!rule) throw new Error('Not found')
    return structuredClone(rule)
  }) as never)
  vi.spyOn(client, 'put').mockImplementation((async (options: never) => {
    await Promise.resolve()
    requests.push(options)
  }) as never)
  vi.spyOn(client, 'request').mockImplementation((async (options: { method: string; url: string }) => {
    await Promise.resolve()
    if (options.method !== 'GET') {
      if (failure) throw failure
      return requests.push(options)
    }
    if (loadFailure) throw loadFailure
    if (options.url === '/tools/groups') return structuredClone(groups)
    if (options.url === '/mcp/servers') {
      if (servers instanceof Error) throw servers
      return structuredClone(servers)
    }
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
  await showPage()
})

afterEach(() => {
  wrapper.unmount()
  vi.restoreAllMocks()
})

async function choose(label: string, user: string) {
  await wrapper.get(`select[aria-label="${label}"]`).setValue(user)
  await flushPromises()
}

const select = (label: string) => wrapper.get<HTMLSelectElement>(`select[aria-label="${label}"]`)
const options = (label: string) =>
  select(label)
    .findAll('option')
    .map((option) => option.text())
const item = (title: string) => wrapper.get(`.item[data-title="${title}"]`)

async function toggleTools(group: string) {
  await item(group).get('a').trigger('click')
  await flushPromises()
}

const setAccess = (uid: string, access: string) =>
  expect.objectContaining({ method: 'PUT', url: '/tools/groups/{uid}/access', path: { uid }, body: access })

describe('assistant-access', () => {
  it('shows the groups of openHAB and of each add-on in their own box', () => {
    const boxes = wrapper.findAll('section').map((box) => [box.attributes('data-title'), box.findAll('select').length])
    expect(boxes).toEqual([
      ['openHAB', 3],
      ['Rules as tools', 2],
      ['MCP Client', 1],
      ['Thing actions', 1],
      ['Microphones', 3]
    ])
    expect(select('items').element.value).toBe('EVERYONE')
    expect(item('search <b>').text()).toContain('About mcp.search')
  })

  it('offers only two values for groups for administrators', () => {
    expect(options('items')).toEqual(['Off', 'Everyone', 'Users', 'Administrators'])
    expect(options('rules')).toEqual(['Off', 'Administrators'])
  })

  it('saves a change at once and shows the stored value', async () => {
    groups[0]!.access = 'USERS'
    await choose('items', 'ADMINISTRATORS')
    expect(confirm).not.toHaveBeenCalled()
    expect(requests).toEqual([setAccess('items', 'ADMINISTRATORS')])
    expect(select('items').element.value).toBe('USERS')
  })

  it('shows the stored value after an error', async () => {
    failure = new Error('Refused <img>')
    await choose('items', 'OFF')
    expect(alert).toHaveBeenCalledOnce()
    expect(alert.mock.calls[0]![0]).toBe('Refused &lt;img&gt;')
    expect(select('items').element.value).toBe('EVERYONE')
  })

  it('names the microphones of administrators before a group for administrators is turned on', async () => {
    await choose('rules', 'ADMINISTRATORS')
    expect(confirm).toHaveBeenCalledOnce()
    const [message, title] = confirm.mock.calls[0]!
    expect(title).toBe('rules: Administrators')
    expect(message).toContain('Change &lt;i&gt;rules&lt;/i&gt;')
    expect(message).toContain('Kitchen &lt;b&gt;')
    expect(message).not.toContain('Hall')
    expect(requests).toEqual([setAccess('rules', 'ADMINISTRATORS')])
  })

  it('names the microphones of administrators only if they had no access before', async () => {
    const group = groups.find((value) => value.uid === 'unshared-items')!
    await choose('unshared-items', 'EVERYONE')
    expect(confirm.mock.calls[0]![0]).not.toContain('Kitchen &lt;b&gt;')
    group.access = 'OFF'
    await choose('unshared-items', 'OFF')
    await choose('unshared-items', 'ADMINISTRATORS')
    expect(confirm.mock.calls[1]![0]).toContain('Kitchen &lt;b&gt;')
  })

  it('does not mention microphones if none has an administrator', async () => {
    kitchenUser = undefined
    await choose('rules', 'ADMINISTRATORS')
    expect(confirm.mock.calls[0]![0]).not.toContain('microphones')
  })

  it('asks before Items that are not shared get a wider access, but not before a narrower one', async () => {
    await choose('unshared-items', 'OFF')
    expect(confirm).not.toHaveBeenCalled()
    await choose('unshared-items', 'USERS')
    expect(confirm).toHaveBeenCalledOnce()
    expect(confirm.mock.calls[0]![0]).toContain('all Items')
    expect(requests).toEqual([setAccess('unshared-items', 'OFF'), setAccess('unshared-items', 'USERS')])
  })

  it('changes nothing after a cancel', async () => {
    answer.confirm = false
    await choose('rules', 'ADMINISTRATORS')
    await choose('Hall', 'boss')
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(requests).toEqual([])
    expect(select('rules').element.value).toBe('OFF')
    expect(select('Hall').element.value).toBe('')
  })

  it('shows and hides the tools of a group', async () => {
    expect(item('items').find('a').exists()).toBe(false)
    await toggleTools('rules')
    expect(item('rules').text()).toContain('Tool rule-list')
    expect(item('Tool rule-list').get('.after').text()).toBe('')
    await toggleTools('rules')
    expect(item('rules').text()).not.toContain('Tool rule-list')
  })

  describe('rules', () => {
    it('shows the access of rules that cannot be edited or read as text', () => {
      expect(select('Tool rule:movie').element.value).toBe('USERS')
      expect(options('Tool rule:movie')).toEqual(['Default (Everyone)', 'Off', 'Everyone', 'Users', 'Administrators'])
      expect(item('Tool rule:file').find('select').exists()).toBe(false)
      expect(item('Tool rule:file').get('.after').text()).toBe('Default (Everyone)')
      expect(item('Tool rule:lost').find('select').exists()).toBe(false)
      expect(item('Tool rule:lost').get('.after').text()).toBe('Off')
      expect(wrapper.text()).not.toContain('None of these can be used')
    })

    it('says that no rule can be used while the group is off', async () => {
      groups[3]!.access = 'OFF'
      await choose('items', 'USERS')
      expect(item('rule-tools').text()).toContain('None of these can be used')
    })

    it('changes only the access, in the rule as it is stored now', async () => {
      rules.movie!.name = 'Renamed meanwhile'
      const expected = structuredClone(rules.movie!)
      expected.triggers[1]!.configuration = { description: 'Starts a movie', access: 'ADMINISTRATORS' }
      await choose('Tool rule:movie', 'ADMINISTRATORS')
      expect(requests).toEqual([expect.objectContaining({ url: '/rules/{ruleUID}', path: { ruleUID: 'movie' }, body: expected })])
    })

    it('removes the access for the default', async () => {
      await choose('Tool rule:movie', '')
      const { triggers } = requests[0]!.body as (typeof rules)[string]
      expect(triggers[1]!.configuration).toEqual({ description: 'Starts a movie' })
    })

    it('does not write a rule that can no longer be edited', async () => {
      rules.movie!.editable = false
      await choose('Tool rule:movie', 'EVERYONE')
      expect(requests).toEqual([])
      expect(alert.mock.calls[0]![0]).toContain('cannot be edited')
      expect(item('Tool rule:movie').find('select').exists()).toBe(false)
    })
  })

  it('starts a new rule that is a tool', async () => {
    const [button, ...others] = wrapper.findAll('button')
    expect(others).toEqual([])
    await button!.trigger('click')
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/settings/rules/add', {
      props: { newTriggers: [{ id: '1', type: 'core.ToolCallTrigger', configuration: {} }] }
    })
  })

  describe('MCP servers', () => {
    const server = (id: string, status: string, options: object = {}) => ({ id, status, url: `https://${id}.example.com`, ...options })
    const box = () => wrapper.get('section[data-title="MCP servers"]')
    const rows = () => box().findAll('.item')

    async function reopen(value: typeof servers) {
      wrapper.unmount()
      servers = value
      await showPage()
    }

    it('has no box for them without the add-on', () => {
      expect(wrapper.find('section[data-title="MCP servers"]').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('Add MCP server')
    })

    it('shows each server with its status and access', async () => {
      await reopen([server('search', 'CONNECTED'), server('new', 'ERROR', { statusMessage: 'Refused <img>' })])
      const [added, search] = rows()
      expect(added!.text()).toContain('Error')
      expect(added!.text()).toContain('Refused <img>')
      // its group is not there yet
      expect(added!.find('select').exists()).toBe(false)
      expect(search!.get('a').attributes('href')).toBe('/settings/ai-tools/mcp-servers/search')
      expect(search!.get('.badge').text()).toBe('Connected')
      expect(search!.get('select').element.value).toBe('USERS')
      // the box the add-on asks for would show the server twice
      expect(wrapper.find('section[data-title="MCP Client"]').exists()).toBe(false)
    })

    it('can add the first server', async () => {
      await reopen([])
      expect(box().get('a').attributes('href')).toBe('/settings/ai-tools/mcp-servers/add')
      await wrapper.get('button').trigger('click')
      expect(navigate).toHaveBeenCalledExactlyOnceWith('/settings/ai-tools/mcp-servers/add')
    })

    it('offers a login only to servers that need one', async () => {
      await reopen([
        server('a', 'LOGIN_REQUIRED'),
        server('b', 'CONNECTED', { loggedIn: true }),
        server('c', 'ERROR', { tokenSet: true }),
        server('d', 'DISABLED')
      ])
      expect(rows().map((row) => row.find('.log-in').exists())).toEqual([true, false, false, false, false])
    })

    it('shows markup in the error of a login as text', async () => {
      await reopen([server('evil', 'LOGIN_REQUIRED')])
      vi.spyOn(window, 'open').mockReturnValue({ close: vi.fn() } as never)
      failure = new Error('Failed: <img src=x onerror="alert(1)">')
      await box().get('.log-in').trigger('click')
      await flushPromises()
      const dialog = document.createElement('div')
      dialog.innerHTML = alert.mock.calls[0]![0]
      expect(dialog.children).toHaveLength(0)
      expect(dialog.textContent).toBe(failure.message)
    })

    it('still shows the other settings if the servers cannot be loaded', async () => {
      await reopen(new Error('Broken'))
      expect(box().text()).toContain('Could not load the MCP servers: Broken')
      expect(select('items').element.value).toBe('EVERYONE')
    })

    describe('while the page is shown', () => {
      const poll = async () => vi.advanceTimersByTimeAsync(5000)

      beforeEach(async () => {
        vi.useFakeTimers()
        await reopen([server('search', 'CONNECTING')])
      })

      afterEach(() => vi.useRealTimers())

      it('loads the tools of a server again once it is connected, and leaves the selects alone', async () => {
        const before = select('items').element
        const ruleRequests = vi.mocked(client.get).mock.calls.length
        servers = [server('search', 'CONNECTED')]
        groups.find((group) => group.uid === 'mcp.search')!.tools = [tool('find')] as never
        await poll()
        expect(rows()[0]!.text()).toContain('Connected')
        expect(rows()[0]!.text()).toContain('Show tools (1)')
        // a new element would close a select that is open
        expect(select('items').element).toBe(before)
        expect(vi.mocked(client.get).mock.calls).toHaveLength(ruleRequests)
      })

      it('stops when another page is opened', async () => {
        await wrapper.get('.page').trigger('dblclick')
        servers = [server('search', 'CONNECTED')]
        await poll()
        expect(rows()[0]!.text()).toContain('Connecting')
      })

      it('tries again after an error', async () => {
        loadFailure = new Error('Restarting')
        await choose('items', 'USERS')
        expect(wrapper.text()).toContain('Could not load the settings: Restarting')
        await poll()
        expect(wrapper.find('section').exists()).toBe(false)
        loadFailure = undefined
        await poll()
        expect(wrapper.text()).not.toContain('Restarting')
        expect(select('items').exists()).toBe(true)
      })
    })
  })

  describe('Things', () => {
    const boxes = () =>
      wrapper
        .get('section[data-title="Thing actions"]')
        .findAll('select')
        .map((box) => box.attributes('aria-label'))

    it('shows only the ones in use until all are wanted', async () => {
      expect(boxes()).toEqual(['Phone'])
      const link = wrapper.get('.show-things')
      expect(link.text()).toBe('Show all Things (2)')
      await link.trigger('click')
      expect(boxes()).toEqual(['Router', 'Phone'])
      await link.trigger('click')
      expect(boxes()).toEqual(['Phone'])
    })

    it('keeps a Thing in the list that was just turned off', async () => {
      groups.find((group) => group.label === 'Phone')!.access = 'OFF'
      await choose('Phone', 'OFF')
      expect(requests).toEqual([setAccess('thing-actions.a.phone', 'OFF')])
      expect(boxes()).toEqual(['Phone'])
    })

    it('asks before a Thing gets a wider access', async () => {
      await wrapper.get('.show-things').trigger('click')
      await choose('Router', 'ADMINISTRATORS')
      expect(confirm.mock.calls[0]![0]).toContain('the actions of this Thing')
      expect(confirm.mock.calls[0]![0]).toContain('Kitchen &lt;b&gt;')
    })

    it('names the actions that stay open to more users than their Thing', async () => {
      const router = groups.find((group) => group.label === 'Router')!
      router.tools = [thingTool('<b>', 'EVERYONE'), thingTool('restart', 'ADMINISTRATORS'), thingTool('reboot')] as never
      await wrapper.get('.show-things').trigger('click')
      await wrapper.get('.page').trigger('click')
      await flushPromises()
      await choose('Router', 'ADMINISTRATORS')
      expect(confirm.mock.calls[0]![0]).toContain('wider setting of their own, which stays: Tool &lt;b&gt; (Everyone)')
      expect(confirm.mock.calls[0]![0]).not.toContain('restart (')

      router.access = 'EVERYONE'
      await wrapper.get('.page').trigger('click')
      await flushPromises()
      confirm.mockClear()
      await choose('Router', 'USERS')
      expect(confirm.mock.calls[0]![0]).toContain('Tool &lt;b&gt; (Everyone)')
      confirm.mockClear()
      await choose('Router', 'OFF')
      expect(confirm).not.toHaveBeenCalled()
    })

    it('asks before an action gets a wider access, but not before a narrower one', async () => {
      await toggleTools('Phone')
      await choose('Tool send', 'ADMINISTRATORS')
      expect(confirm).not.toHaveBeenCalled()
      answer.confirm = false
      await choose('Tool send', 'EVERYONE')
      expect(confirm).toHaveBeenCalledOnce()
      expect(confirm.mock.calls[0]![1]).toBe('Tool send: Everyone')
      expect(select('Tool send').element.value).toBe('')
      // the default is wider than its own access
      await choose('Tool delete', '')
      expect(confirm).toHaveBeenCalledTimes(2)
      expect(requests).toHaveLength(1)
    })

    it('sets and removes the access of an action', async () => {
      await toggleTools('Phone')
      expect(select('Tool send').element.value).toBe('')
      expect(select('Tool delete').element.value).toBe('ADMINISTRATORS')
      await choose('Tool send', 'EVERYONE')
      await choose('Tool delete', '')
      expect(requests).toEqual([
        expect.objectContaining({ method: 'PUT', url: '/tools/{uid}/access', path: { uid: 'send' }, body: 'EVERYONE' }),
        expect.objectContaining({ method: 'DELETE', url: '/tools/{uid}/access', path: { uid: 'delete' } })
      ])
    })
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

import { describe, it, expect, vi, afterEach } from 'vitest'

import { client } from '@/api/client.gen'
import { ApiError } from '@/js/hey-api'
import {
  MCP_LOGIN_CHANNEL,
  MCP_SERVER_ID_PATTERN,
  type McpServer,
  accessReset,
  announceMcpLogin,
  canLogIn,
  isHttpUrl,
  isMcpOAuthCallbackPage,
  isReservedMcpServerId,
  isUnusedMcpServer,
  isValidMcpServerId,
  mcpErrorMessage,
  mcpOAuthCallbackParams,
  mcpOAuthCallbackUrl,
  mcpServerForm,
  mcpServerUpdate,
  openMcpLogin,
  secretUpdate,
  storedSecretsKept,
  toMcpServerUpdate
} from './mcp'

const server: McpServer = {
  id: 'notion',
  url: 'https://mcp.notion.com/mcp',
  enabled: true,
  access: 'USERS',
  alwaysConfirm: false,
  clientId: 'my-client',
  tokenSet: false,
  clientSecretSet: true,
  loggedIn: true,
  status: 'CONNECTED',
  statusMessage: null,
  toolCount: 12
}

// core leaves out the fields that are null
const serverWithoutNulls: McpServer = {
  id: 'search',
  url: 'http://127.0.0.1:3000/mcp',
  enabled: false,
  access: 'OFF',
  alwaysConfirm: true,
  tokenSet: true,
  clientSecretSet: false,
  loggedIn: false,
  status: 'DISABLED',
  toolCount: 0
}

function fakeWindow() {
  return { opener: {} as unknown, location: { href: 'about:blank' }, close: vi.fn() }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('mcpOAuthCallbackUrl', () => {
  it('puts the callback page on the given origin', () => {
    expect(mcpOAuthCallbackUrl('http://192.168.1.10:8080')).toBe('http://192.168.1.10:8080/mcp/oauth/callback')
    expect(mcpOAuthCallbackUrl('https://connect.myopenhab.org')).toBe('https://connect.myopenhab.org/mcp/oauth/callback')
  })

  it('uses the origin of the current page by default', () => {
    expect(mcpOAuthCallbackUrl()).toBe(`${window.location.origin}/mcp/oauth/callback`)
  })
})

describe('isMcpOAuthCallbackPage', () => {
  it('recognizes the callback page only', () => {
    expect(isMcpOAuthCallbackPage('/mcp/oauth/callback')).toBe(true)
    expect(isMcpOAuthCallbackPage('/')).toBe(false)
    expect(isMcpOAuthCallbackPage('/settings/mcp-servers/')).toBe(false)
  })
})

describe('mcpOAuthCallbackParams', () => {
  it('reads a successful login', () => {
    expect(mcpOAuthCallbackParams('?code=abc%2F123&state=xyz&iss=https%3A%2F%2Fauth.example.com')).toEqual({
      code: 'abc/123',
      state: 'xyz',
      iss: 'https://auth.example.com',
      error: null,
      errorDescription: null
    })
  })

  it('reads a failed login and decodes + as a space', () => {
    expect(mcpOAuthCallbackParams('?error=access_denied&error_description=The+user%20said+no&state=xyz')).toEqual({
      code: null,
      state: 'xyz',
      iss: null,
      error: 'access_denied',
      errorDescription: 'The user said no'
    })
  })

  it('returns nulls without a query', () => {
    expect(mcpOAuthCallbackParams('')).toEqual({ code: null, state: null, iss: null, error: null, errorDescription: null })
  })
})

describe('server ids', () => {
  it('accepts letters, digits, _ and -', () => {
    expect(isValidMcpServerId('search')).toBe(true)
    expect(isValidMcpServerId('My_Server-2')).toBe(true)
  })

  it('rejects other ids', () => {
    expect(isValidMcpServerId('')).toBe(false)
    expect(isValidMcpServerId('my server')).toBe(false)
    expect(isValidMcpServerId('a/b')).toBe(false)
    expect(isValidMcpServerId('a.b')).toBe(false)
  })

  it('reserves the address of the page to add a server', () => {
    expect(isReservedMcpServerId('add')).toBe(true)
    expect(isReservedMcpServerId('Add')).toBe(true)
    expect(isReservedMcpServerId('address')).toBe(false)
  })

  it('has a pattern that browsers accept, as they compile it with the v flag', () => {
    const regex = new RegExp(`^(?:${MCP_SERVER_ID_PATTERN})$`, 'v')
    expect(regex.test('My_Server-2')).toBe(true)
    expect(regex.test('a b')).toBe(false)
  })
})

describe('isHttpUrl', () => {
  it('accepts http and https URLs only', () => {
    expect(isHttpUrl('https://mcp.notion.com/mcp')).toBe(true)
    expect(isHttpUrl('http://127.0.0.1:3000/mcp')).toBe(true)
    expect(isHttpUrl('ftp://example.com')).toBe(false)
    expect(isHttpUrl('mcp.notion.com')).toBe(false)
    expect(isHttpUrl('')).toBe(false)
  })
})

describe('canLogIn', () => {
  it('offers a login when the server needs one and has no token', () => {
    expect(canLogIn({ ...server, status: 'LOGIN_REQUIRED' })).toBe(true)
  })

  it('offers a login on an error, as a server may answer a forgotten token with one', () => {
    expect(canLogIn({ ...server, status: 'ERROR', loggedIn: true })).toBe(true)
  })

  it('offers a new login on a connected server that is logged in, as a tool may need more permissions', () => {
    expect(canLogIn({ ...server, status: 'CONNECTED', loggedIn: true })).toBe(true)
  })

  it('does not offer a login with a static token or on a connected server without a login', () => {
    expect(canLogIn({ ...server, status: 'LOGIN_REQUIRED', tokenSet: true })).toBe(false)
    expect(canLogIn({ ...server, status: 'ERROR', tokenSet: true })).toBe(false)
    expect(canLogIn({ ...server, status: 'CONNECTED', loggedIn: true, tokenSet: true })).toBe(false)
    expect(canLogIn({ ...server, status: 'CONNECTED', loggedIn: false })).toBe(false)
    expect(canLogIn({ ...server, status: 'CONNECTING' })).toBe(false)
    expect(canLogIn({ ...server, status: 'DISABLED' })).toBe(false)
  })
})

describe('isUnusedMcpServer', () => {
  it('is only true for a connected server whose access is off', () => {
    expect(isUnusedMcpServer('CONNECTED', 'OFF')).toBe(true)
    expect(isUnusedMcpServer('CONNECTED', 'ADMINISTRATORS')).toBe(false)
    expect(isUnusedMcpServer('DISABLED', 'OFF')).toBe(false)
    expect(isUnusedMcpServer('ERROR', 'OFF')).toBe(false)
  })
})

describe('accessReset', () => {
  it('is true if a server that others may use moves to another host', () => {
    const reset = (changes: object) => accessReset(server, { ...mcpServerForm(server), ...changes })
    expect(reset({})).toBe(false)
    expect(reset({ url: 'https://example.com/mcp' })).toBe(true)
    expect(reset({ url: 'https://example.com/mcp', access: 'EVERYONE' })).toBe(false)
    const off = { ...server, access: 'OFF' as const }
    expect(accessReset(off, { ...mcpServerForm(off), url: 'https://example.com/mcp' })).toBe(false)
  })
})

describe('storedSecretsKept', () => {
  const stored = { ...server, tokenSet: true }
  const kept = (changes: { url?: string; clientId?: string }) => storedSecretsKept(stored, { ...mcpServerForm(stored), ...changes })

  it('keeps both when only the path changes or the URL means the same address', () => {
    expect(kept({})).toEqual({ token: true, clientSecret: true })
    expect(kept({ url: 'https://MCP.notion.com:443/other ' })).toEqual({ token: true, clientSecret: true })
  })

  it('drops both when the scheme, host or port changes', () => {
    for (const url of ['http://mcp.notion.com/mcp', 'https://example.com/mcp', 'https://mcp.notion.com:8443/mcp']) {
      expect(kept({ url })).toEqual({ token: false, clientSecret: false })
    }
  })

  it('drops only the client secret when the client id changes', () => {
    expect(kept({ clientId: 'other' })).toEqual({ token: true, clientSecret: false })
    expect(kept({ clientId: '' })).toEqual({ token: true, clientSecret: false })
  })

  it('does not count a URL that is still being typed as a change', () => {
    expect(kept({ url: 'https://' })).toEqual({ token: true, clientSecret: true })
  })

  it('has nothing to keep when nothing is stored', () => {
    const empty = { ...server, tokenSet: false, clientSecretSet: false }
    expect(storedSecretsKept(empty, mcpServerForm(empty))).toEqual({ token: false, clientSecret: false })
  })
})

describe('update payloads', () => {
  it('keeps a secret when nothing is entered, removes it on request and sets it otherwise', () => {
    expect(secretUpdate('', false)).toBeNull()
    expect(secretUpdate('  ', false)).toBeNull()
    expect(secretUpdate('', true)).toBe('')
    expect(secretUpdate('new', true)).toBe('')
    expect(secretUpdate(' new ', false)).toBe('new')
  })

  it('fills the form of a new server with defaults', () => {
    expect(mcpServerForm()).toEqual({
      id: '',
      url: '',
      enabled: true,
      access: 'ADMINISTRATORS',
      alwaysConfirm: false,
      clientId: '',
      token: '',
      removeToken: false,
      clientSecret: '',
      removeClientSecret: false
    })
  })

  it('sends the form of an unchanged server without its secrets and access', () => {
    expect(toMcpServerUpdate(mcpServerForm(server), server)).toEqual({
      url: 'https://mcp.notion.com/mcp',
      enabled: true,
      alwaysConfirm: false,
      clientId: 'my-client',
      token: null,
      clientSecret: null
    })
  })

  it('sends the changes of the form', () => {
    const form = {
      ...mcpServerForm(server),
      access: 'OFF' as const,
      url: ' https://example.com/mcp ',
      clientId: '',
      token: 'secret-token',
      removeClientSecret: true
    }
    expect(toMcpServerUpdate(form, server)).toEqual({
      url: 'https://example.com/mcp',
      enabled: true,
      access: 'OFF',
      alwaysConfirm: false,
      clientId: null,
      token: 'secret-token',
      clientSecret: ''
    })
  })

  it('sends the access of a new server', () => {
    expect(toMcpServerUpdate(mcpServerForm())).toMatchObject({ access: 'ADMINISTRATORS' })
  })

  it('changes a flag of a server without touching its URL, client id, access or secrets', () => {
    expect(mcpServerUpdate(server, { enabled: false })).toEqual({
      url: 'https://mcp.notion.com/mcp',
      enabled: false,
      alwaysConfirm: false,
      clientId: 'my-client',
      token: null,
      clientSecret: null
    })
  })

  it('copes with the fields core leaves out when they are null', () => {
    expect(mcpServerForm(serverWithoutNulls).clientId).toBe('')
    expect(mcpServerUpdate(serverWithoutNulls, { enabled: true })).toEqual({
      url: 'http://127.0.0.1:3000/mcp',
      enabled: true,
      alwaysConfirm: true,
      clientId: null,
      token: null,
      clientSecret: null
    })
  })
})

describe('mcpErrorMessage', () => {
  it('returns the message of an openHAB error body', async () => {
    const response = new Response(JSON.stringify({ error: { message: 'No OAuth metadata', 'http-code': 400 } }), { status: 400 })
    expect(await mcpErrorMessage(new ApiError('Bad request', response))).toBe('No OAuth metadata')
  })

  it('returns the message of a 404 error body, e.g. for the login to an unknown server', async () => {
    const response = new Response(JSON.stringify({ error: { message: 'MCP server foo not found', 'http-code': 404 } }), {
      status: 404
    })
    expect(await mcpErrorMessage(new ApiError('Not Found', response))).toBe('MCP server foo not found')
  })

  it('falls back to the status text without such a body', async () => {
    expect(await mcpErrorMessage(new ApiError('Not Found', new Response('', { status: 404 })))).toBe('Not Found')
    expect(await mcpErrorMessage(new Error('Network down'))).toBe('Network down')
  })
})

describe('openMcpLogin', () => {
  it('opens the window before the request and sends it to the login page', async () => {
    const loginWindow = fakeWindow()
    const open = vi.spyOn(window, 'open').mockReturnValue(loginWindow as unknown as Window)
    let resolveLogin: (value: { loginUrl: string }) => void = () => {}
    const request = vi.spyOn(client, 'request').mockReturnValue(
      new Promise((resolve) => {
        resolveLogin = resolve
      }) as never
    )

    const result = openMcpLogin('notion', 'http://openhab:8080/mcp/oauth/callback')
    // still inside the click: the window must be open already
    expect(open).toHaveBeenCalledWith('', 'openhab-mcp-login', 'popup,width=600,height=720')
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: '/mcp/servers/{id}/login',
        path: { id: 'notion' },
        body: { callbackUrl: 'http://openhab:8080/mcp/oauth/callback' }
      })
    )

    resolveLogin({ loginUrl: 'https://auth.example.com/authorize?state=xyz' })
    expect(await result).toBe(true)
    expect(loginWindow.opener).toBeNull()
    expect(loginWindow.location.href).toBe('https://auth.example.com/authorize?state=xyz')
    expect(loginWindow.close).not.toHaveBeenCalled()
  })

  it('closes the window and passes on the error if the login cannot be started', async () => {
    const loginWindow = fakeWindow()
    vi.spyOn(window, 'open').mockReturnValue(loginWindow as unknown as Window)
    const error = new ApiError('Bad request', new Response('', { status: 400 }))
    vi.spyOn(client, 'request').mockRejectedValue(error)

    await expect(openMcpLogin('notion')).rejects.toBe(error)
    expect(loginWindow.close).toHaveBeenCalled()
    expect(loginWindow.location.href).toBe('about:blank')
  })

  it('reports a blocked window without starting the login', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null)
    const request = vi.spyOn(client, 'request')

    expect(await openMcpLogin('notion')).toBe(false)
    expect(request).not.toHaveBeenCalled()
  })
})

describe('announceMcpLogin', () => {
  it('posts the outcome on the login channel', () => {
    const posted: { name: string; message: unknown }[] = []
    vi.stubGlobal(
      'BroadcastChannel',
      class {
        name: string
        constructor(name: string) {
          this.name = name
        }
        postMessage(message: unknown) {
          posted.push({ name: this.name, message })
        }
        close() {}
      }
    )

    announceMcpLogin({ ok: true, serverId: 'notion' })
    expect(posted).toEqual([{ name: MCP_LOGIN_CHANNEL, message: { ok: true, serverId: 'notion' } }])
  })
})

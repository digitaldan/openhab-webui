import { describe, it, expect, afterEach } from 'vitest'

import authMixin from './auth-mixin'

describe('tryExchangeAuthorizationCode', () => {
  afterEach(() => {
    sessionStorage.clear()
    window.history.replaceState(null, '', '/')
  })

  it('leaves the code and state of an MCP login to the callback page', async () => {
    sessionStorage.setItem('openhab.ui:authState', 'sign-in-state')
    window.history.replaceState(null, '', '/mcp/oauth/callback?code=abc&state=xyz')

    await expect(authMixin.methods.tryExchangeAuthorizationCode.call({})).rejects.toBeUndefined()
    expect(window.location.search).toBe('?code=abc&state=xyz')
    expect(sessionStorage.getItem('openhab.ui:authState')).toBe('sign-in-state')
  })

  it('still takes the code and state of the sign-in to Main UI', async () => {
    sessionStorage.setItem('openhab.ui:authState', 'sign-in-state')
    window.history.replaceState(null, '', '/?code=abc&state=other-state')

    await expect(authMixin.methods.tryExchangeAuthorizationCode.call({})).rejects.toBe('Invalid state')
    expect(sessionStorage.getItem('openhab.ui:authState')).toBeNull()
  })
})

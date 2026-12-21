import { describe, it, expect, vi, afterEach } from 'vitest'

import authMixin from './auth-mixin'

const stores = vi.hoisted(() => ({ hasOverviewPage: false }))

vi.mock('@/js/stores/useRuntimeStore', () => ({
  useRuntimeStore: () => ({ apiEndpoint: (type: string) => (type === 'ui' ? '/rest/ui' : null) })
}))
vi.mock('@/js/stores/useComponentsStore', () => ({
  useComponentsStore: () => ({ page: (uid: string) => (uid === 'overview' && stores.hasOverviewPage ? { uid } : null) })
}))

afterEach(() => {
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
  stores.hasOverviewPage = false
})

describe('tryExchangeAuthorizationCode', () => {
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

describe('authorizeForSetupIfNeeded', () => {
  it('signs in to launch the setup wizard on a new installation', () => {
    const authorize = vi.fn()
    authMixin.methods.authorizeForSetupIfNeeded.call({ authorize }, null)
    expect(authorize).toHaveBeenCalledWith(true)
  })

  it('does not sign in on the MCP login callback page, which would lose the login', () => {
    window.history.replaceState(null, '', '/mcp/oauth/callback?code=abc&state=xyz')
    const authorize = vi.fn()
    authMixin.methods.authorizeForSetupIfNeeded.call({ authorize }, null)
    expect(authorize).not.toHaveBeenCalled()
  })

  it('does not sign in after a sign-in or once the setup has run', () => {
    const authorize = vi.fn()
    authMixin.methods.authorizeForSetupIfNeeded.call({ authorize }, 'refresh-token')
    stores.hasOverviewPage = true
    authMixin.methods.authorizeForSetupIfNeeded.call({ authorize }, null)
    expect(authorize).not.toHaveBeenCalled()
  })
})

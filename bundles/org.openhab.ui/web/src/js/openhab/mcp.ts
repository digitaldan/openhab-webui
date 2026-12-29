/**
 * Access to the MCP servers that openHAB connects to, and the login to servers that need OAuth.
 *
 * The REST endpoints are not in the generated client yet, so the requests are made with the client directly.
 */
import { client } from '@/api/client.gen'
import { ApiError, getErrorMessage } from '@/js/hey-api'
import type { ToolAccess } from '@/js/openhab/assistant-access'

export type McpServerStatus = 'DISABLED' | 'CONNECTING' | 'CONNECTED' | 'LOGIN_REQUIRED' | 'ERROR'

/** A server as core returns it. Core leaves out fields that are null. */
export interface McpServer {
  id: string
  url: string
  enabled: boolean
  /** Who may use the tools of the server. */
  access: ToolAccess
  alwaysConfirm: boolean
  clientId?: string | null
  /** A static access token is stored. The token itself is never returned. */
  tokenSet: boolean
  /** An OAuth client secret is stored. The secret itself is never returned. */
  clientSecretSet: boolean
  /** OAuth tokens are stored for the server. */
  loggedIn: boolean
  status: McpServerStatus
  statusMessage?: string | null
  toolCount: number
}

/**
 * The body to create or replace a server. For `token` and `clientSecret`, null keeps the stored value and an empty
 * string removes it.
 */
export interface McpServerUpdate {
  url: string
  enabled: boolean
  /** Who may use the tools of the server. Without it, an existing server keeps its access. */
  access?: ToolAccess
  alwaysConfirm: boolean
  clientId: string | null
  token: string | null
  clientSecret: string | null
}

/** The query parameters the authorization server sends to the callback page. */
export interface McpOAuthCallback {
  code: string | null
  state: string | null
  iss: string | null
  error: string | null
  errorDescription: string | null
}

/** What the callback page tells the other pages when a login has finished. */
export interface McpLoginMessage {
  ok: boolean
  serverId?: string
  message?: string
}

/** The values of the add and edit form. Secrets are write-only, so they start empty. */
export interface McpServerForm {
  id: string
  url: string
  enabled: boolean
  access: ToolAccess
  alwaysConfirm: boolean
  clientId: string
  token: string
  removeToken: boolean
  clientSecret: string
  removeClientSecret: boolean
}

/** Valid server ids, for the pattern attribute of an input. The - is escaped as browsers compile it with the v flag. */
export const MCP_SERVER_ID_PATTERN = '[A-Za-z0-9_\\-]+'

/** The route of the page the authorization server returns to after a login. */
export const MCP_OAUTH_CALLBACK_PATH = '/mcp/oauth/callback'

/** The BroadcastChannel the callback page uses, as the login window may have lost its opener. */
export const MCP_LOGIN_CHANNEL = 'openhab-mcp-login'

const LOGIN_WINDOW_NAME = 'openhab-mcp-login'
const LOGIN_WINDOW_FEATURES = 'popup,width=600,height=720'

async function request<T>(method: 'GET' | 'PUT' | 'POST' | 'DELETE', url: string, options: { id?: string; body?: unknown } = {}) {
  return client.request<{ 200: T }, unknown, true, 'data'>({
    method,
    url,
    path: options.id !== undefined ? { id: options.id } : undefined,
    body: options.body,
    responseStyle: 'data',
    throwOnError: true
  })
}

export async function getMcpServers(): Promise<McpServer[]> {
  return request<McpServer[]>('GET', '/mcp/servers')
}

export async function getMcpServer(id: string): Promise<McpServer> {
  return request<McpServer>('GET', '/mcp/servers/{id}', { id })
}

/** Checks whether a server with the given id exists, as saving a server replaces an existing one. */
export async function mcpServerExists(id: string): Promise<boolean> {
  try {
    await getMcpServer(id)
    return true
  } catch (err) {
    if (err instanceof ApiError && err.response.status === 404) return false
    throw err
  }
}

export async function putMcpServer(id: string, update: McpServerUpdate): Promise<McpServer> {
  return request<McpServer>('PUT', '/mcp/servers/{id}', { id, body: update })
}

export async function deleteMcpServer(id: string): Promise<void> {
  await request<unknown>('DELETE', '/mcp/servers/{id}', { id })
}

export async function logOutOfMcpServer(id: string): Promise<McpServer> {
  return request<McpServer>('POST', '/mcp/servers/{id}/logout', { id })
}

export async function finishMcpLogin(callback: McpOAuthCallback): Promise<McpServer> {
  return request<McpServer>('POST', '/mcp/oauth/callback', { body: callback })
}

/**
 * Opens a login window and sends it to the login page of the server.
 *
 * Call it directly from a click handler: the window is opened before anything is awaited, as browsers block windows
 * that are opened later.
 *
 * @returns false if the browser blocked the window
 * @throws the error of the request if the login cannot be started; the window is closed then
 */
export async function openMcpLogin(id: string, callbackUrl: string = mcpOAuthCallbackUrl()): Promise<boolean> {
  const loginWindow = window.open('', LOGIN_WINDOW_NAME, LOGIN_WINDOW_FEATURES)
  if (!loginWindow) return false
  try {
    const { loginUrl } = await request<{ loginUrl: string }>('POST', '/mcp/servers/{id}/login', { id, body: { callbackUrl } })
    // The login page must not be able to navigate Main UI
    try {
      loginWindow.opener = null
    } catch {
      // the window shows another site already, from an earlier login, so its opener cannot be set
    }
    loginWindow.location.href = loginUrl
    return true
  } catch (err) {
    loginWindow.close()
    throw err
  }
}

/**
 * Returns the address of the callback page on the address the user is using right now. Main UI is always served at
 * the root of its origin: its routes, its REST client and its own sign-in all rely on that.
 */
export function mcpOAuthCallbackUrl(origin: string = window.location.origin): string {
  return new URL(MCP_OAUTH_CALLBACK_PATH, origin).href
}

export function isMcpOAuthCallbackPage(pathname: string = window.location.pathname): boolean {
  return pathname === MCP_OAUTH_CALLBACK_PATH
}

/** Reads the parameters of the callback page from its query string. Missing ones are null. */
export function mcpOAuthCallbackParams(search: string): McpOAuthCallback {
  const params = new URLSearchParams(search)
  return {
    code: params.get('code'),
    state: params.get('state'),
    iss: params.get('iss'),
    error: params.get('error'),
    errorDescription: params.get('error_description')
  }
}

export function announceMcpLogin(message: McpLoginMessage): void {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(MCP_LOGIN_CHANNEL)
  channel.postMessage(message)
  channel.close()
}

/** Calls the listener when a login has finished in another window. Returns a function that stops it. */
export function onMcpLogin(listener: (message: McpLoginMessage) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {}
  const channel = new BroadcastChannel(MCP_LOGIN_CHANNEL)
  channel.onmessage = (event: MessageEvent<McpLoginMessage>) => listener(event.data)
  return () => channel.close()
}

export function mcpStatusColor(status: McpServerStatus): string {
  switch (status) {
    case 'CONNECTED':
      return 'green'
    case 'CONNECTING':
      return 'yellow'
    case 'LOGIN_REQUIRED':
      return 'orange'
    case 'ERROR':
      return 'red'
    default:
      return 'gray'
  }
}

/**
 * Whether to offer a login. Core accepts one in any status unless a static token is set. It is offered on errors too,
 * as some servers answer a forgotten token with an error instead of asking for a login.
 * On a connected server, a new login can grant permissions that a tool lacks.
 */
export function canLogIn(server: McpServer): boolean {
  if (server.tokenSet) return false
  return server.status === 'LOGIN_REQUIRED' || server.status === 'ERROR' || (server.status === 'CONNECTED' && server.loggedIn)
}

/** Whether a server is connected for nothing, as nobody may use its tools. */
export function isUnusedMcpServer(status: McpServerStatus, access: ToolAccess): boolean {
  return status === 'CONNECTED' && access === 'OFF'
}

export function isValidMcpServerId(id: string): boolean {
  return new RegExp(`^(?:${MCP_SERVER_ID_PATTERN})$`).test(id)
}

/** The page to add a server is at the address that a server with this id would have. Routes ignore the case. */
export function isReservedMcpServerId(id: string): boolean {
  return id.toLowerCase() === 'add'
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export function mcpServerForm(server?: McpServer): McpServerForm {
  return {
    id: server?.id ?? '',
    url: server?.url ?? '',
    enabled: server?.enabled ?? true,
    access: server?.access ?? 'ADMINISTRATORS',
    alwaysConfirm: server?.alwaysConfirm ?? false,
    clientId: server?.clientId ?? '',
    token: '',
    removeToken: false,
    clientSecret: '',
    removeClientSecret: false
  }
}

/** Whether the URL still leads to the same scheme, host and port. An incomplete one counts as unchanged. */
function sameOrigin(server: McpServer, form: McpServerForm): boolean {
  const url = form.url.trim()
  return !isHttpUrl(url) || new URL(url).origin === new URL(server.url).origin
}

/** Whether saving the form gives the tools back to administrators only, as they are the ones of another server now. */
export function accessReset(server: McpServer, form: McpServerForm): boolean {
  return !sameOrigin(server, form) && form.access === server.access && (form.access === 'USERS' || form.access === 'EVERYONE')
}

/**
 * Returns which stored secrets core keeps when the form is saved. It drops both when the scheme, host or port of the URL
 * changes, and the client secret when the client id changes. An incomplete URL counts as unchanged.
 */
export function storedSecretsKept(server: McpServer, form: McpServerForm): { token: boolean; clientSecret: boolean } {
  const kept = sameOrigin(server, form)
  const sameClient = form.clientId.trim() === (server.clientId ?? '')
  return { token: kept && server.tokenSet, clientSecret: kept && sameClient && server.clientSecretSet }
}

/** Returns the value to send for a write-only secret: null keeps the stored value, an empty string removes it. */
export function secretUpdate(input: string, remove: boolean): string | null {
  if (remove) return ''
  return input.trim() || null
}

/**
 * Returns the update that saves the form.
 *
 * @param server the server as it was loaded, or nothing for a new one. An unchanged access is left out, as it may have
 *          been changed on the AI Tools page since.
 */
export function toMcpServerUpdate(form: McpServerForm, server?: McpServer | null): McpServerUpdate {
  return {
    url: form.url.trim(),
    enabled: form.enabled,
    ...(form.access !== server?.access ? { access: form.access } : {}),
    alwaysConfirm: form.alwaysConfirm,
    clientId: form.clientId.trim() || null,
    token: secretUpdate(form.token, form.removeToken),
    clientSecret: secretUpdate(form.clientSecret, form.removeClientSecret)
  }
}

/**
 * Returns the update that keeps a server as it is, apart from the given changes. The URL and client id are sent
 * unchanged, as changing them logs the server out. The access is left out, which keeps the stored one.
 */
export function mcpServerUpdate(server: McpServer, changes: Partial<Pick<McpServerUpdate, 'enabled'>> = {}): McpServerUpdate {
  return {
    url: server.url,
    enabled: server.enabled,
    alwaysConfirm: server.alwaysConfirm,
    clientId: server.clientId ?? null,
    token: null,
    clientSecret: null,
    ...changes
  }
}

/** Returns the message of openHAB's JSON error body if there is one, else a generic message for the error. */
export async function mcpErrorMessage(err: unknown): Promise<string> {
  if (err instanceof ApiError) {
    try {
      const body = (await err.response.clone().json()) as { error?: { message?: unknown } } | null
      const message = body?.error?.message
      if (typeof message === 'string' && message) return message
    } catch {
      // not a JSON error body
    }
  }
  return getErrorMessage(err)
}

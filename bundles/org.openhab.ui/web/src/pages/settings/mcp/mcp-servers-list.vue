<template>
  <f7-page class="mcp-servers-page" @page:afterin="onPageAfterIn" @page:beforeout="onPageBeforeOut">
    <f7-navbar>
      <oh-nav-content :title="t('mcp.servers.title')" back-link="Settings" back-link-url="/settings/" :f7router />
    </f7-navbar>

    <f7-block class="block-narrow">
      <f7-col>
        <f7-block-footer class="padding-horizontal">
          {{ t('mcp.servers.description') }}
        </f7-block-footer>

        <!-- skeleton for not ready -->
        <group-box v-if="!ready && !loadError" v-deferred class="skeleton-text skeleton-effect-blink" title="MCP server">
          <f7-list media-list>
            <f7-list-item title="https://mcp.example.com/mcp" footer="Connected" />
          </f7-list>
        </group-box>

        <f7-block-footer v-if="loadError" class="padding-horizontal text-color-red">
          {{ t('mcp.servers.loadFailed', { message: loadError }) }}
        </f7-block-footer>

        <group-box v-for="server in servers" :key="server.id" class="mcp-server" :title="server.id">
          <template #after-title>
            <f7-badge :color="statusColor(server.status)">
              {{ t(`mcp.status.${server.status}`) }}
            </f7-badge>
          </template>
          <f7-block-footer v-if="accessHint(server)" class="padding-horizontal">
            {{ accessHint(server) }}
            <f7-link :href="ASSISTANT_ACCESS_PATH">
              {{ t('mcp.access.link') }}
            </f7-link>
          </f7-block-footer>
          <f7-list media-list>
            <f7-list-item
              :link="`/settings/mcp-servers/${server.id}`"
              :title="server.url"
              :subtitle="server.statusMessage || undefined"
              :footer="details(server)" />
          </f7-list>
          <f7-card-footer>
            <f7-button small :disabled="busy === server.id" @click="toggleEnabled(server)">
              {{ server.enabled ? t('dialogs.disable') : t('dialogs.enable') }}
            </f7-button>
            <f7-button v-if="canLogIn(server)" small fill :disabled="busy === server.id" @click="logIn(server)">
              {{ t('mcp.servers.logIn') }}
            </f7-button>
            <f7-button v-if="server.loggedIn" small :disabled="busy === server.id" @click="logOut(server)">
              {{ t('mcp.servers.logOut') }}
            </f7-button>
            <f7-button small color="red" :disabled="busy === server.id" @click="remove(server)">
              {{ t('dialogs.delete') }}
            </f7-button>
          </f7-card-footer>
        </group-box>
      </f7-col>
    </f7-block>

    <f7-block v-if="ready && !servers.length" class="block-narrow">
      <empty-state-placeholder icon="hammer" :title="t('mcp.servers.empty.title')" :text="t('mcp.servers.empty.text')" />
    </f7-block>

    <template #fixed>
      <f7-fab v-show="ready" position="right-bottom" color="theme-alt" href="/settings/mcp-servers/add">
        <f7-icon ios="f7:plus" md="material:add" aurora="f7:plus" />
      </f7-fab>
    </template>
  </f7-page>
</template>

<style lang="stylus">
.mcp-servers-page
  .mcp-server .card-footer
    justify-content flex-start
    flex-wrap wrap
    gap 8px
</style>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import type { Router } from 'framework7'
import { useI18n } from 'vue-i18n'

import EmptyStatePlaceholder from '@/components/empty-state-placeholder.vue'
import { showAlertDialog, showConfirmDialog, showToast } from '@/js/dialog-promises'
import { loadLocaleMessages } from '@/js/i18n'
import { ASSISTANT_ACCESS_PATH, getFullAccess } from '@/js/openhab/assistant-access'
import {
  MCP_LOGIN_CHANNEL,
  type McpLoginMessage,
  type McpServer,
  type McpServerStatus,
  canLogIn,
  deleteMcpServer,
  getMcpServers,
  logOutOfMcpServer,
  mcpAccessHint,
  mcpErrorMessage,
  mcpServerUpdate,
  openMcpLogin,
  putMcpServer
} from '@/js/openhab/mcp'
import { escapeHtml } from '@/pages/list-helpers'

// --- Constants/Store/Types ---
// The status of a server changes after it connects, so the list is refreshed while the page is shown
const POLL_INTERVAL_MS = 5000

const { t, mergeLocaleMessage } = useI18n({ useScope: 'local' })

// --- Defines ---
defineProps<{
  f7router: Router.Router
}>()

// --- State/Data ---
const ready = ref<boolean>(false)
const loadError = ref<string | null>(null)
const servers = ref<McpServer[]>([])
const busy = ref<string | null>(null)
// null while it is not known
const fullAccess = ref<boolean | null>(null)

let loading = false
let reloadWhenLoaded = false
let pollTimer: ReturnType<typeof setInterval> | null = null
let loginChannel: BroadcastChannel | null = null

// --- Lifecycle hooks ---
onMounted(() => {
  void loadLocaleMessages('mcp', mergeLocaleMessage)
  if (typeof BroadcastChannel !== 'undefined') {
    loginChannel = new BroadcastChannel(MCP_LOGIN_CHANNEL)
    loginChannel.onmessage = (event: MessageEvent<McpLoginMessage>) => onLoginFinished(event.data)
  }
})

onUnmounted(() => {
  stopPolling()
  loginChannel?.close()
  loginChannel = null
})

// --- Methods ---
function onPageAfterIn() {
  void load()
  void loadFullAccess()
  stopPolling()
  pollTimer = setInterval(() => void load(), POLL_INTERVAL_MS)
}

function onPageBeforeOut() {
  stopPolling()
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer)
  pollTimer = null
}

async function load() {
  // a list requested during a refresh could already be out of date, so load it again afterwards
  if (loading) {
    reloadWhenLoaded = true
    return
  }
  loading = true
  try {
    servers.value = (await getMcpServers()).sort((s1, s2) => s1.id.localeCompare(s2.id))
    loadError.value = null
    ready.value = true
  } catch (err) {
    // keep showing the last list if a refresh fails
    if (!ready.value) loadError.value = await mcpErrorMessage(err)
    console.error('Failed to load the MCP servers:', err)
  } finally {
    loading = false
    if (reloadWhenLoaded) {
      reloadWhenLoaded = false
      void load()
    }
  }
}

async function loadFullAccess() {
  try {
    fullAccess.value = await getFullAccess()
  } catch (err) {
    fullAccess.value = null
    console.error('Failed to load the assistant access:', err)
  }
}

function onLoginFinished(message: McpLoginMessage) {
  void load()
  if (message?.ok && message.serverId) void showToast(t('mcp.servers.loggedIn', { id: escapeHtml(message.serverId) }))
}

function statusColor(status: McpServerStatus): string {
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

function details(server: McpServer): string {
  const parts: string[] = []
  if (server.status === 'CONNECTED') parts.push(t('mcp.servers.toolCount', server.toolCount))
  if (server.shared) parts.push(t('mcp.servers.shared'))
  if (server.alwaysConfirm) parts.push(t('mcp.servers.alwaysConfirm'))
  return parts.join(' · ')
}

function accessHint(server: McpServer): string | null {
  const key = mcpAccessHint(server.status, server.shared, fullAccess.value)
  return key ? t(key) : null
}

async function run(server: McpServer, action: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = server.id
  try {
    await action()
  } catch (err) {
    await showAlertDialog(escapeHtml(await mcpErrorMessage(err)), t('mcp.servers.actionFailed'))
  } finally {
    busy.value = null
    void load()
  }
}

function toggleEnabled(server: McpServer) {
  void run(server, () => putMcpServer(server.id, mcpServerUpdate(server, { enabled: !server.enabled })))
}

function logOut(server: McpServer) {
  void run(server, async () => {
    await logOutOfMcpServer(server.id)
    void showToast(t('mcp.servers.loggedOut', { id: escapeHtml(server.id) }))
  })
}

async function remove(server: McpServer) {
  const question = t('mcp.servers.deleteConfirm', { id: escapeHtml(server.id) })
  if (!(await showConfirmDialog(question, t('mcp.servers.deleteTitle')))) return
  await run(server, async () => {
    await deleteMcpServer(server.id)
    void showToast(t('mcp.servers.deleted', { id: escapeHtml(server.id) }))
  })
}

async function logIn(server: McpServer) {
  // openMcpLogin opens the login window before it awaits anything, so the window still counts as opened by this click
  try {
    if (!(await openMcpLogin(server.id))) await showAlertDialog(t('mcp.login.popupBlocked'), t('mcp.login.failed'))
  } catch (err) {
    // the server may have been deleted meanwhile
    void load()
    await showAlertDialog(escapeHtml(await mcpErrorMessage(err)), t('mcp.login.failed'))
  }
}
</script>

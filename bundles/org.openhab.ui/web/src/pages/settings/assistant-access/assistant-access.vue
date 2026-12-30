<template>
  <f7-page class="assistant-access-page" @page:afterin="onPageAfterIn" @page:beforeout="stopPolling">
    <f7-navbar>
      <oh-nav-content :title="t('access.title')" back-link="Settings" back-link-url="/settings/" :f7router />
    </f7-navbar>

    <f7-block class="block-narrow">
      <f7-col>
        <f7-block-footer class="padding-horizontal">
          {{ t('access.description') }}
          <div v-for="access in accessValues()" :key="access" class="legend">
            <b>{{ t(`access.value.${access}`) }}:</b> {{ t(`access.legend.${access}`) }}
            <f7-link v-if="access === 'EVERYONE'" :href="API_SECURITY_PATH">{{ t('access.apiSecurity') }}</f7-link>
          </div>
        </f7-block-footer>
        <f7-block-footer v-if="loadError" class="padding-horizontal text-color-red">
          {{ t('access.loadFailed', { message: loadError }) }}
        </f7-block-footer>

        <template v-if="ready">
          <group-box v-for="section in sections" :key="section.kind + section.title" :title="sectionTitle(section)">
            <f7-block-footer v-if="section.kind === 'servers' && serversError" class="padding-horizontal text-color-red">
              {{ t('mcp.servers.loadFailed', { message: serversError }) }}
            </f7-block-footer>
            <f7-block-footer v-if="section.kind === 'things'" class="padding-horizontal">
              {{ t('access.things.description') }}
            </f7-block-footer>
            <f7-list>
              <f7-list-item v-for="{ key, group, server } in shownRows(section)" :key="key" :title="server ? undefined : group?.label">
                <template v-if="server" #title>
                  <f7-link :href="`${AI_TOOLS_PATH}mcp-servers/${server.id}`">{{ server.id }}</f7-link>
                  <f7-badge class="status" :color="mcpStatusColor(server.status)">{{ t(`mcp.status.${server.status}`) }}</f7-badge>
                </template>
                <template #footer>
                  <div v-if="server">{{ server.statusMessage }}</div>
                  <div v-else>{{ group?.description }}</div>
                  <f7-link v-if="server && server.status !== 'CONNECTED' && canLogIn(server)" class="log-in" @click="logIn(server)">
                    {{ t('mcp.servers.logIn') }}
                  </f7-link>
                  <f7-link v-if="group?.tools.length" :aria-expanded="opened.has(group.uid)" @click="toggleTools(group)">
                    {{ opened.has(group.uid) ? t('access.tools.hide') : t('access.tools.show', { count: group.tools.length }) }}
                  </f7-link>
                </template>
                <template v-if="group" #after>
                  <div class="input input-dropdown">
                    <select
                      :key="revision"
                      :aria-label="group.label"
                      :value="group.access"
                      :disabled="busy"
                      @change="changeGroup(group, $event)">
                      <option v-for="access in accessValues(group)" :key="access" :value="access">
                        {{ t(`access.value.${access}`) }}
                      </option>
                    </select>
                  </div>
                </template>
                <template v-if="group && opened.has(group.uid) && group.tools.length" #root-end>
                  <f7-block-footer v-if="group.toolAccess && group.access === 'OFF'" class="padding-horizontal">
                    {{ t('access.tools.off') }}
                  </f7-block-footer>
                  <f7-list class="tools">
                    <f7-list-item
                      v-for="tool in group.tools"
                      :key="tool.uid"
                      :title="tool.label"
                      :after="group.toolAccess && !isEditable(tool) ? ownAccess(group, tool) : undefined">
                      <template v-if="group.toolAccess && isEditable(tool)" #after>
                        <div class="input input-dropdown">
                          <select
                            :key="revision"
                            :aria-label="tool.label"
                            :value="tool.access ?? ''"
                            :disabled="busy"
                            @change="changeTool(group, tool, $event)">
                            <option value="">
                              {{ defaultAccess(group) }}
                            </option>
                            <option v-for="access in accessValues()" :key="access" :value="access">
                              {{ t(`access.value.${access}`) }}
                            </option>
                          </select>
                        </div>
                      </template>
                    </f7-list-item>
                  </f7-list>
                </template>
              </f7-list-item>
              <f7-list-item v-if="section.kind === 'servers'">
                <f7-link :href="ADD_SERVER_PATH">{{ t('mcp.edit.addTitle') }}</f7-link>
              </f7-list-item>
              <f7-list-item v-if="section.kind === 'rules'">
                <f7-link @click="addRule">{{ t('access.rules.add') }}</f7-link>
              </f7-list-item>
              <f7-list-item v-if="section.kind === 'things' && section.rows.some((row) => !usedThings.has(row.key))">
                <f7-link class="show-things" :aria-expanded="allThings" @click="allThings = !allThings">
                  {{ allThings ? t('access.things.showUsed') : t('access.things.showAll', { count: section.rows.length }) }}
                </f7-link>
              </f7-list-item>
            </f7-list>
          </group-box>

          <group-box :title="t('access.sources.title')">
            <f7-block-footer class="padding-horizontal">
              {{ t('access.sources.description') }}
            </f7-block-footer>
            <f7-list>
              <f7-list-input
                v-for="source in audio.sources"
                :key="`${source.id}-${revision}`"
                type="select"
                :label="source.label"
                :info="source.available ? undefined : t('access.sources.unavailable')"
                :value="source.user ?? ''"
                :disabled="busy"
                @change="changeUser(source, $event.target.value)">
                <option value="">
                  {{ t('access.sources.anonymous') }}
                </option>
                <option v-if="source.user && !findUser(source.user)" :value="source.user">
                  {{ t('access.sources.missingUser', { user: source.user }) }}
                </option>
                <option v-for="user in audio.users" :key="user.name" :value="user.name">
                  {{ user.admin ? t('access.sources.admin', { user: user.name }) : user.name }}
                </option>
              </f7-list-input>
              <f7-list-item v-if="!audio.sources.length" :title="t('access.sources.empty')" />
            </f7-list>
          </group-box>
        </template>
      </f7-col>
    </f7-block>

    <template #fixed>
      <f7-fab v-show="ready" position="right-bottom" color="theme-alt">
        <f7-icon ios="f7:plus" md="material:add" aurora="f7:plus" />
        <f7-icon ios="f7:xmark" md="material:close" aurora="f7:xmark" />
        <f7-fab-buttons position="top">
          <f7-fab-button v-if="servers" :label="t('mcp.edit.addTitle')" fab-close @click="f7router.navigate(ADD_SERVER_PATH)">
            <f7-icon size="20" f7="hammer" />
          </f7-fab-button>
          <f7-fab-button :label="t('access.rules.add')" fab-close @click="addRule">
            <f7-icon size="20" f7="wand_stars" />
          </f7-fab-button>
        </f7-fab-buttons>
      </f7-fab>
    </template>
  </f7-page>
</template>

<style lang="stylus">
.assistant-access-page
  .legend
    margin-top 4px
  .item-title
    white-space normal
  .item-footer .link
    margin-top 4px
    margin-right 16px
  .status
    margin-left 8px
  .item-after .input:after
    display none
  .item-after select
    padding-right 20px
    text-align-last right
    color var(--f7-text-color)
  .tools
    margin 0
</style>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import type { Router } from 'framework7'
import { useI18n } from 'vue-i18n'

import { showAlertDialog, showConfirmDialog, showToast } from '@/js/dialog-promises'
import { loadLocaleMessages } from '@/js/i18n'
import {
  type AssignableUser,
  type AudioSourceUser,
  type AudioSourceUsers,
  type GroupTool,
  type ToolAccess,
  type ToolGroup,
  type ToolGroupRow,
  type ToolGroupSection,
  AI_TOOLS_PATH,
  RULE_GROUP,
  RULE_TOOL_TRIGGER,
  accessQuestion,
  accessValues,
  adminSources,
  canSetRuleAccess,
  getAudioSourceUsers,
  getToolGroups,
  hasWiderAccess,
  isThingGroup,
  setAudioSourceUser,
  setRuleAccess,
  setToolAccess,
  setToolGroupAccess,
  toolGroupSections,
  toolRuleUID
} from '@/js/openhab/assistant-access'
import { type McpServer, canLogIn, getMcpServers, mcpErrorMessage, mcpStatusColor, onMcpLogin, openMcpLogin } from '@/js/openhab/mcp'
import { useRuntimeStore } from '@/js/stores/useRuntimeStore'
import { escapeHtml } from '@/pages/list-helpers'

// --- Constants/Store/Types ---
const API_SECURITY_PATH = '/settings/services/org.openhab.restauth'
const ADD_SERVER_PATH = `${AI_TOOLS_PATH}mcp-servers/add`
// The status of a server changes after it connects, so the servers are checked while the page is shown
const POLL_INTERVAL_MS = 5000

const { t, mergeLocaleMessage } = useI18n({ useScope: 'local' })

// --- Defines ---
const props = defineProps<{
  f7router: Router.Router
}>()

// --- State/Data ---
const ready = ref<boolean>(false)
const loadError = ref<string | null>(null)
const busy = ref<boolean>(false)
const groups = ref<ToolGroup[]>([])
// null without the add-on that connects to MCP servers
const servers = ref<McpServer[] | null>(null)
const serversError = ref<string | null>(null)
// UIDs of the groups whose tools are shown
const opened = ref<Set<string>>(new Set([RULE_GROUP]))
// whether all Things are shown, and the UIDs of the groups of those that are shown anyway
const allThings = ref<boolean>(false)
const usedThings = ref<Set<string>>(new Set())
// whether the access of a rule can be changed, by the UID of its tool
const editableRules = ref<Map<string, boolean>>(new Map())
const audio = ref<AudioSourceUsers>({ sources: [], users: [] })
// Framework7 inputs keep what was clicked, so they are created again to show the stored values after a cancel
const revision = ref<number>(0)

let loads = 0
let pollTimer: ReturnType<typeof setInterval> | null = null
let stopLoginListener: (() => void) | null = null

// --- Computed ---
const sections = computed(() => toolGroupSections(groups.value, servers.value))

// --- Lifecycle hooks ---
onMounted(() => {
  void loadLocaleMessages('assistant-access', mergeLocaleMessage)
  void loadLocaleMessages('mcp', mergeLocaleMessage)
  stopLoginListener = onMcpLogin((message) => {
    // the page of a server also listens, and this one stays behind it
    if (!pollTimer) return
    void load()
    if (message.ok && message.serverId) void showToast(t('mcp.servers.loggedIn', { id: escapeHtml(message.serverId) }))
  })
})

onUnmounted(() => {
  stopPolling()
  stopLoginListener?.()
})

// --- Methods ---
function onPageAfterIn() {
  // the rules may have been edited on another page
  editableRules.value.clear()
  void load()
  stopPolling()
  pollTimer = setInterval(() => void refreshServers(), POLL_INTERVAL_MS)
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer)
  pollTimer = null
}

async function loadServers(): Promise<McpServer[] | null> {
  if (!useRuntimeStore().apiEndpoint('mcp')) return null
  return (await getMcpServers()).sort((s1, s2) => s1.id.localeCompare(s2.id))
}

/** Loads everything again if a server changed, as its tools may have changed too. */
async function refreshServers() {
  if (busy.value) return
  if (loadError.value) return load()
  if (!ready.value) return
  const latest = await loadServers().catch(() => null)
  if (latest && !busy.value && JSON.stringify(latest) !== JSON.stringify(servers.value)) await load()
}

async function load() {
  const run = ++loads
  try {
    // the other settings are still useful if the servers cannot be loaded
    let failure: string | null = null
    const mcpServers = loadServers().catch(async (err) => {
      failure = await mcpErrorMessage(err)
      return []
    })
    const [toolGroups, sources, latest] = await Promise.all([getToolGroups(), getAudioSourceUsers(), mcpServers])
    await loadEditableRules(toolGroups.filter((group) => opened.value.has(group.uid)))
    // a later load has newer values
    if (run !== loads) return
    servers.value = latest
    serversError.value = failure
    // a Thing that was just turned off stays where it is
    for (const group of toolGroups) if (isThingGroup(group) && group.access !== 'OFF') usedThings.value.add(group.uid)
    groups.value = toolGroups
    audio.value = sources
    loadError.value = null
    ready.value = true
  } catch (err) {
    const message = await mcpErrorMessage(err)
    if (run !== loads) return
    loadError.value = message
    // what was loaded before may no longer be true
    ready.value = false
  }
}

async function loadEditableRules(shown: ToolGroup[]) {
  const tools = shown.filter((group) => group.toolAccess).flatMap((group) => group.tools)
  await Promise.all(
    tools.map(async (tool) => {
      const ruleUID = toolRuleUID(tool)
      if (ruleUID === null || editableRules.value.has(tool.uid)) return
      // a rule that cannot be read cannot be changed either
      editableRules.value.set(tool.uid, await canSetRuleAccess(ruleUID).catch(() => false))
    })
  )
}

function toggleTools(group: ToolGroup) {
  if (opened.value.delete(group.uid)) return
  opened.value.add(group.uid)
  void loadEditableRules([group])
}

function sectionTitle(section: ToolGroupSection): string {
  return section.kind === 'servers' ? t('mcp.servers.title') : (section.title ?? t('access.groups.core'))
}

function shownRows(section: ToolGroupSection): ToolGroupRow[] {
  return section.kind === 'things' && !allThings.value ? section.rows.filter((row) => usedThings.value.has(row.key)) : section.rows
}

function addRule() {
  const newTriggers = [{ id: '1', type: RULE_TOOL_TRIGGER, configuration: {} }]
  props.f7router.navigate('/settings/rules/add', { props: { newTriggers } })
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

function isEditable(tool: GroupTool): boolean {
  return !!tool.accessEditable || editableRules.value.get(tool.uid) === true
}

function defaultAccess(group: ToolGroup): string {
  return t('access.value.default', { access: t(`access.value.${group.access}`) })
}

function ownAccess(group: ToolGroup, tool: GroupTool): string {
  return tool.access ? t(`access.value.${tool.access}`) : defaultAccess(group)
}

function findUser(name: string): AssignableUser | undefined {
  return audio.value.users.find((user) => user.name === name)
}

async function save(confirmed: (() => Promise<boolean>) | null, action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  try {
    if (!confirmed || (await confirmed())) await action()
  } catch (err) {
    await showAlertDialog(escapeHtml(await mcpErrorMessage(err)), t('access.saveFailed'))
  } finally {
    await load()
    revision.value++
    busy.value = false
  }
}

async function confirmAccess(label: string, access: ToolAccess, parts: string[], wasOff: boolean): Promise<boolean> {
  // administrators, and so their microphones, already had any other access
  if (wasOff) {
    // another administrator may have assigned a user since the page was opened
    const sources = adminSources(await getAudioSourceUsers()).map((source) => escapeHtml(source.label))
    if (sources.length) parts.push(t('access.confirm.sources', { sources: sources.join(', ') }))
  }
  const title = t('access.confirm.title', { group: escapeHtml(label), access: t(`access.value.${access}`) })
  return showConfirmDialog(parts.join('<br><br>'), title)
}

function changeGroup(group: ToolGroup, event: Event) {
  const access = (event.target as HTMLSelectElement).value as ToolAccess
  void save(
    async () => {
      const question = accessQuestion(group, access)
      const parts = question ? [t(question)] : []
      if (question && group.administratorsOnly) parts.push(escapeHtml(group.description))
      // the actions of a Thing are not shown at first
      if (isThingGroup(group) && access !== 'OFF') {
        const tools = group.tools.filter((tool) => hasWiderAccess(tool, access))
        const names = tools.map((tool) => `${escapeHtml(tool.label)} (${t(`access.value.${tool.access!}`)})`)
        if (names.length) parts.push(t('access.confirm.widerTools', { tools: names.join(', ') }))
      }
      return !parts.length || confirmAccess(group.label, access, parts, group.access === 'OFF')
    },
    async () => setToolGroupAccess(group.uid, access)
  )
}

function changeTool(group: ToolGroup, tool: GroupTool, event: Event) {
  const access = (event.target as HTMLSelectElement).value as ToolAccess | ''
  const ruleUID = toolRuleUID(tool)
  void save(
    async () => {
      const oldAccess = tool.access ?? group.access
      const newAccess = access || group.access
      if (!isThingGroup(group) || !hasWiderAccess({ ...tool, access: newAccess }, oldAccess)) return true
      return confirmAccess(tool.label, newAccess, [t('access.confirm.thing-action')], oldAccess === 'OFF')
    },
    async () => {
      if (tool.accessEditable) await setToolAccess(tool.uid, access || null)
      else if (ruleUID !== null) {
        editableRules.value.delete(tool.uid)
        if (!(await setRuleAccess(ruleUID, access || null))) throw new Error(t('access.rules.notEditable'))
      }
    }
  )
}

function changeUser(source: AudioSourceUser, name: string) {
  if (name === (source.user ?? '')) return
  void save(
    async () => !findUser(name)?.admin || showConfirmDialog(t('access.sources.adminConfirm'), t('access.sources.adminTitle')),
    async () => setAudioSourceUser(source.id, name)
  )
}
</script>

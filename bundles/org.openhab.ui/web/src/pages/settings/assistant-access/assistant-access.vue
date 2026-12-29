<template>
  <f7-page class="assistant-access-page" @page:afterin="load">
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
          <group-box v-for="section in sections" :key="section.title ?? ''" :title="section.title ?? t('access.groups.core')">
            <f7-block-footer v-if="section.things" class="padding-horizontal">
              {{ t('access.things.description') }}
            </f7-block-footer>
            <f7-list>
              <f7-list-item v-for="group in shownGroups(section)" :key="group.uid" :title="group.label">
                <template #footer>
                  <div>{{ group.description }}</div>
                  <f7-link v-if="group.tools.length" :aria-expanded="opened.has(group.uid)" @click="toggleTools(group)">
                    {{ opened.has(group.uid) ? t('access.tools.hide') : t('access.tools.show', { count: group.tools.length }) }}
                  </f7-link>
                </template>
                <template #after>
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
                <template v-if="opened.has(group.uid) && group.tools.length" #root-end>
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
                            @change="changeTool(tool, $event)">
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
              <f7-list-item v-if="section.things && section.groups.some((group) => !usedThings.has(group.uid))">
                <f7-link class="show-things" :aria-expanded="allThings" @click="allThings = !allThings">
                  {{ allThings ? t('access.things.showUsed') : t('access.things.showAll', { count: section.groups.length }) }}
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
import { computed, onMounted, ref } from 'vue'
import type { Router } from 'framework7'
import { useI18n } from 'vue-i18n'

import { showAlertDialog, showConfirmDialog } from '@/js/dialog-promises'
import { loadLocaleMessages } from '@/js/i18n'
import {
  type AssignableUser,
  type AudioSourceUser,
  type AudioSourceUsers,
  type GroupTool,
  type ToolAccess,
  type ToolGroup,
  type ToolGroupSection,
  RULE_GROUP,
  accessQuestion,
  accessValues,
  adminSources,
  canSetRuleAccess,
  getAudioSourceUsers,
  getToolGroups,
  isThingGroup,
  setAudioSourceUser,
  setRuleAccess,
  setToolAccess,
  setToolGroupAccess,
  toolGroupSections,
  toolRuleUID
} from '@/js/openhab/assistant-access'
import { mcpErrorMessage } from '@/js/openhab/mcp'
import { escapeHtml } from '@/pages/list-helpers'

// --- Constants/Store/Types ---
const API_SECURITY_PATH = '/settings/services/org.openhab.restauth'

const { t, mergeLocaleMessage } = useI18n({ useScope: 'local' })

// --- Defines ---
defineProps<{
  f7router: Router.Router
}>()

// --- State/Data ---
const ready = ref<boolean>(false)
const loadError = ref<string | null>(null)
const busy = ref<boolean>(false)
const groups = ref<ToolGroup[]>([])
// UIDs of the groups whose tools are shown
const opened = ref<Set<string>>(new Set([RULE_GROUP]))
// whether all Things are shown, and the UIDs of the groups of those that are shown anyway
const allThings = ref<boolean>(false)
const usedThings = ref<Set<string>>(new Set())
// UIDs of the rules whose access can be changed
const editableRules = ref<Set<string>>(new Set())
const audio = ref<AudioSourceUsers>({ sources: [], users: [] })
// Framework7 inputs keep what was clicked, so they are created again to show the stored values after a cancel
const revision = ref<number>(0)

// --- Computed ---
const sections = computed(() => toolGroupSections(groups.value))

// --- Lifecycle hooks ---
onMounted(() => void loadLocaleMessages('assistant-access', mergeLocaleMessage))

// --- Methods ---
async function load() {
  try {
    const [toolGroups, sources] = await Promise.all([getToolGroups(), getAudioSourceUsers()])
    await loadEditableRules(toolGroups.filter((group) => opened.value.has(group.uid)))
    // a Thing that was just turned off stays where it is
    for (const group of toolGroups) if (isThingGroup(group) && group.access !== 'OFF') usedThings.value.add(group.uid)
    groups.value = toolGroups
    audio.value = sources
    loadError.value = null
    ready.value = true
  } catch (err) {
    loadError.value = await mcpErrorMessage(err)
    // what was loaded before may no longer be true
    ready.value = false
  }
  revision.value++
}

async function loadEditableRules(shown: ToolGroup[]) {
  const tools = shown.filter((group) => group.toolAccess).flatMap((group) => group.tools)
  await Promise.all(
    tools.map(async (tool) => {
      const ruleUID = toolRuleUID(tool)
      if (ruleUID === null) return
      // a rule that cannot be read cannot be changed either
      const editable = await canSetRuleAccess(ruleUID).catch(() => false)
      if (editable) editableRules.value.add(tool.uid)
      else editableRules.value.delete(tool.uid)
    })
  )
}

function toggleTools(group: ToolGroup) {
  if (opened.value.delete(group.uid)) return
  opened.value.add(group.uid)
  void loadEditableRules([group])
}

function shownGroups(section: ToolGroupSection): ToolGroup[] {
  return section.things && !allThings.value ? section.groups.filter((group) => usedThings.value.has(group.uid)) : section.groups
}

function isEditable(tool: GroupTool): boolean {
  return !!tool.accessEditable || editableRules.value.has(tool.uid)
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
    busy.value = false
  }
}

function changeGroup(group: ToolGroup, event: Event) {
  const access = (event.target as HTMLSelectElement).value as ToolAccess
  void save(
    async () => {
      const question = accessQuestion(group, access)
      if (!question) return true
      const parts = [t(question)]
      if (group.administratorsOnly) parts.push(escapeHtml(group.description))
      // administrators, and so their microphones, already had any other access
      if (group.access === 'OFF') {
        // another administrator may have assigned a user since the page was opened
        const sources = adminSources(await getAudioSourceUsers()).map((source) => escapeHtml(source.label))
        if (sources.length) parts.push(t('access.confirm.sources', { sources: sources.join(', ') }))
      }
      const title = t('access.confirm.title', { group: escapeHtml(group.label), access: t(`access.value.${access}`) })
      return showConfirmDialog(parts.join('<br><br>'), title)
    },
    async () => setToolGroupAccess(group.uid, access)
  )
}

function changeTool(tool: GroupTool, event: Event) {
  const access = (event.target as HTMLSelectElement).value as ToolAccess | ''
  const ruleUID = toolRuleUID(tool)
  void save(null, async () => {
    if (tool.accessEditable) await setToolAccess(tool.uid, access || null)
    else if (ruleUID !== null && !(await setRuleAccess(ruleUID, access || null))) throw new Error(t('access.rules.notEditable'))
  })
}

function changeUser(source: AudioSourceUser, name: string) {
  if (name === (source.user ?? '')) return
  void save(
    async () => !findUser(name)?.admin || showConfirmDialog(t('access.sources.adminConfirm'), t('access.sources.adminTitle')),
    async () => setAudioSourceUser(source.id, name)
  )
}
</script>

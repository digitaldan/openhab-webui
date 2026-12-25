<template>
  <f7-page @page:afterin="load">
    <f7-navbar>
      <oh-nav-content :title="t('access.title')" back-link="Settings" back-link-url="/settings/" :f7router />
    </f7-navbar>

    <f7-block class="block-narrow">
      <f7-col>
        <f7-block-footer class="padding-horizontal">
          {{ t('access.description') }}
        </f7-block-footer>
        <f7-block-footer v-if="loadError" class="padding-horizontal text-color-red">
          {{ t('access.loadFailed', { message: loadError }) }}
        </f7-block-footer>

        <template v-if="ready">
          <group-box :title="t('access.full.title')">
            <f7-list>
              <f7-list-item :title="t('access.full.title')" :footer="fullAccess ? t('access.full.on') : t('access.full.off')">
                <template #after>
                  <f7-toggle :key="revision" :checked="fullAccess" :disabled="busy" @toggle:change="changeFullAccess" />
                </template>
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

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { Router } from 'framework7'
import { useI18n } from 'vue-i18n'

import { showAlertDialog, showConfirmDialog } from '@/js/dialog-promises'
import { loadLocaleMessages } from '@/js/i18n'
import {
  type AssignableUser,
  type AudioSourceUser,
  type AudioSourceUsers,
  adminSources,
  getAudioSourceUsers,
  getFullAccess,
  setAudioSourceUser,
  setFullAccess
} from '@/js/openhab/assistant-access'
import { mcpErrorMessage } from '@/js/openhab/mcp'
import { escapeHtml } from '@/pages/list-helpers'

const { t, mergeLocaleMessage } = useI18n({ useScope: 'local' })

// --- Defines ---
defineProps<{
  f7router: Router.Router
}>()

// --- State/Data ---
const ready = ref<boolean>(false)
const loadError = ref<string | null>(null)
const busy = ref<boolean>(false)
const fullAccess = ref<boolean>(false)
const audio = ref<AudioSourceUsers>({ sources: [], users: [] })
// Framework7 inputs keep what was clicked, so they are created again to show the stored values after a cancel
const revision = ref<number>(0)

// --- Lifecycle hooks ---
onMounted(() => void loadLocaleMessages('assistant-access', mergeLocaleMessage))

// --- Methods ---
async function load() {
  try {
    const [full, sources] = await Promise.all([getFullAccess(), getAudioSourceUsers()])
    fullAccess.value = full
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

function findUser(name: string): AssignableUser | undefined {
  return audio.value.users.find((user) => user.name === name)
}

async function save(confirmed: () => Promise<boolean>, action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  try {
    if (await confirmed()) await action()
  } catch (err) {
    await showAlertDialog(escapeHtml(await mcpErrorMessage(err)), t('access.saveFailed'))
  } finally {
    await load()
    busy.value = false
  }
}

function changeFullAccess(value: boolean) {
  if (value === fullAccess.value) return
  void save(
    async () => {
      if (!value) return true
      // another administrator may have assigned a user since the page was opened
      const sources = adminSources(await getAudioSourceUsers()).map((source) => escapeHtml(source.label))
      const parts = [t('access.full.confirm')]
      if (sources.length) parts.push(t('access.full.confirmSources', { sources: sources.join(', ') }))
      return showConfirmDialog(parts.join('<br><br>'), t('access.full.title'))
    },
    async () => setFullAccess(value)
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

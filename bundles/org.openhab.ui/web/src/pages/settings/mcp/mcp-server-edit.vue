<template>
  <f7-page ref="pageMcpServerEdit" class="mcp-server-edit-page">
    <f7-navbar>
      <oh-nav-content
        :title="pageTitle + dirtyIndicator"
        back-link-url="/settings/mcp-servers/"
        :save-link="loaded ? `${t('dialogs.save')}${$device.desktop ? ' (Ctrl-S)' : ''}` : undefined"
        :f7router
        @save="save()" />
    </f7-navbar>

    <f7-block v-if="loadError" class="block-narrow">
      <f7-block-footer class="padding-horizontal text-color-red">
        {{ t('mcp.edit.loadFailed', { message: loadError }) }}
      </f7-block-footer>
    </f7-block>

    <f7-block v-if="loaded" class="block-narrow">
      <f7-col>
        <group-box :title="t('mcp.edit.server')">
          <f7-block-footer v-if="server && isUnusedMcpServer(server.status, form.access)" class="padding-horizontal">
            {{ t('mcp.access.nobody') }}
            <f7-link :href="ASSISTANT_ACCESS_PATH">
              {{ t('mcp.access.link') }}
            </f7-link>
          </f7-block-footer>
          <f7-list inline-labels no-hairlines-md>
            <f7-list-input
              v-if="createMode"
              :label="t('mcp.edit.id')"
              type="text"
              :placeholder="t('mcp.edit.idPlaceholder')"
              :info="t('mcp.edit.idInfo')"
              :value="form.id"
              required
              validate
              :pattern="MCP_SERVER_ID_PATTERN"
              :error-message="t('mcp.edit.idInvalid')"
              clear-button
              @input="form.id = $event.target.value" />
            <f7-list-input
              :label="t('mcp.edit.url')"
              type="url"
              placeholder="https://mcp.example.com/mcp"
              :info="t('mcp.edit.urlInfo')"
              :value="form.url"
              required
              validate
              pattern="https?://.+"
              :error-message="t('mcp.edit.urlInvalid')"
              clear-button
              @input="form.url = $event.target.value" />
            <f7-list-item :title="t('mcp.edit.enabled')" :footer="t('mcp.edit.enabledInfo')">
              <template #after>
                <f7-toggle :checked="form.enabled" @toggle:change="form.enabled = $event" />
              </template>
            </f7-list-item>
            <f7-list-input
              type="select"
              :label="t('mcp.edit.access')"
              :info="t(server && accessReset(server, form) ? 'mcp.edit.accessReset' : 'mcp.edit.accessInfo')"
              :value="form.access"
              @input="form.access = $event.target.value">
              <option v-for="access in accessValues()" :key="access" :value="access">
                {{ t(`access.value.${access}`) }}
              </option>
            </f7-list-input>
            <f7-list-item :title="t('mcp.edit.alwaysConfirm')" :footer="t('mcp.edit.alwaysConfirmInfo')">
              <template #after>
                <f7-toggle :checked="form.alwaysConfirm" @toggle:change="form.alwaysConfirm = $event" />
              </template>
            </f7-list-item>

            <f7-list-item accordion-item :accordion-item-opened="advancedOpened" :title="t('mcp.edit.advanced')">
              <f7-accordion-content>
                <f7-list inline-labels no-hairlines-md>
                  <f7-list-input
                    :label="t('mcp.edit.token')"
                    type="password"
                    autocomplete="new-password"
                    :placeholder="secretPlaceholder(server?.tokenSet, secretsKept.token)"
                    :info="tokenDropped ? t('mcp.edit.tokenDroppedInfo') : t('mcp.edit.tokenInfo')"
                    :value="form.token"
                    :disabled="form.removeToken"
                    clear-button
                    @input="form.token = $event.target.value" />
                  <f7-list-item
                    v-if="secretsKept.token"
                    checkbox
                    :checked="form.removeToken"
                    :title="t('mcp.edit.removeToken')"
                    @change="form.removeToken = $event.target.checked" />
                  <f7-list-input
                    :label="t('mcp.edit.clientId')"
                    type="text"
                    :info="t('mcp.edit.clientIdInfo')"
                    :value="form.clientId"
                    clear-button
                    @input="form.clientId = $event.target.value" />
                  <f7-list-input
                    :label="t('mcp.edit.clientSecret')"
                    type="password"
                    autocomplete="new-password"
                    :placeholder="secretPlaceholder(server?.clientSecretSet, secretsKept.clientSecret)"
                    :info="clientSecretDropped ? t('mcp.edit.clientSecretDroppedInfo') : t('mcp.edit.clientSecretInfo')"
                    :value="form.clientSecret"
                    :disabled="form.removeClientSecret"
                    clear-button
                    @input="form.clientSecret = $event.target.value" />
                  <f7-list-item
                    v-if="secretsKept.clientSecret"
                    checkbox
                    :checked="form.removeClientSecret"
                    :title="t('mcp.edit.removeClientSecret')"
                    @change="form.removeClientSecret = $event.target.checked" />
                </f7-list>
              </f7-accordion-content>
            </f7-list-item>
          </f7-list>
        </group-box>

        <f7-list v-if="!createMode">
          <f7-list-button color="red" :title="t('dialogs.delete')" @click="remove()" />
        </f7-list>
      </f7-col>
    </f7-block>
  </f7-page>
</template>

<style lang="stylus">
.mcp-server-edit-page
  .item-label
    white-space normal
</style>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { Router } from 'framework7'
import { f7 } from 'framework7-vue'
import { useI18n } from 'vue-i18n'
import { onKeyStroke } from '@vueuse/core'

import { showAlertDialog, showConfirmDialog, showToast } from '@/js/dialog-promises'
import { loadLocaleMessages } from '@/js/i18n'
import { ASSISTANT_ACCESS_PATH, accessValues } from '@/js/openhab/assistant-access'
import {
  MCP_SERVER_ID_PATTERN,
  type McpServer,
  type McpServerForm,
  accessReset,
  deleteMcpServer,
  getMcpServer,
  isHttpUrl,
  isReservedMcpServerId,
  isUnusedMcpServer,
  isValidMcpServerId,
  mcpErrorMessage,
  mcpServerExists,
  mcpServerForm,
  putMcpServer,
  storedSecretsKept,
  toMcpServerUpdate
} from '@/js/openhab/mcp'
import { escapeHtml } from '@/pages/list-helpers'
import { useDirty } from '@/pages/useDirty'

// --- Constants/Store/Types ---
const { t, mergeLocaleMessage } = useI18n({ useScope: 'local' })

// --- Defines ---
const props = defineProps<{
  f7router: Router.Router
  serverId?: string
  createMode?: boolean
}>()

// --- Composables ---
const { dirty, dirtyIndicator, setupDirtyWatch } = useDirty('pageMcpServerEdit')

// --- State/Data ---
const loaded = ref<boolean>(false)
const form = ref<McpServerForm>(mcpServerForm())
const server = ref<McpServer | null>(null)
// only set when loading, so the section does not close while the user edits it
const advancedOpened = ref<boolean>(false)
const loadError = ref<string | null>(null)
let saving = false

// --- Computed ---
const pageTitle = computed(() => (props.createMode ? t('mcp.edit.addTitle') : (props.serverId ?? '')))
const secretsKept = computed(() => (server.value ? storedSecretsKept(server.value, form.value) : { token: false, clientSecret: false }))
const tokenDropped = computed(() => !!server.value?.tokenSet && !secretsKept.value.token)
const clientSecretDropped = computed(() => !!server.value?.clientSecretSet && !secretsKept.value.clientSecret)

// --- Watchers ---
// the values count as unchanged once they are loaded
setupDirtyWatch(() => (loaded.value ? form.value : null))

// a secret that is dropped anyway can be entered again, so its field must not stay disabled
watch(secretsKept, (kept) => {
  if (!kept.token) form.value.removeToken = false
  if (!kept.clientSecret) form.value.removeClientSecret = false
})

// --- Lifecycle hooks ---
onMounted(() => {
  void loadLocaleMessages('mcp', mergeLocaleMessage)
  // the names of the access values
  void loadLocaleMessages('assistant-access', mergeLocaleMessage)
  void load()
})

if (f7.device.desktop) {
  onKeyStroke(['s', 'S'], (e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault()
      void save()
    }
  })
}

// --- Methods ---
function secretPlaceholder(stored: boolean | undefined, kept: boolean): string {
  if (!stored) return t('mcp.edit.secretNotSet')
  return kept ? t('mcp.edit.secretSet') : t('mcp.edit.secretDropped')
}

async function load() {
  if (props.createMode || !props.serverId) {
    loaded.value = true
    return
  }
  try {
    const stored = await getMcpServer(props.serverId)
    server.value = stored
    advancedOpened.value = !!stored.clientId || stored.tokenSet || stored.clientSecretSet
    form.value = mcpServerForm(stored)
    loaded.value = true
  } catch (err) {
    loadError.value = await mcpErrorMessage(err)
  }
}

async function save() {
  const values = form.value
  if (!loaded.value || saving) return
  const id = props.createMode ? values.id.trim() : (props.serverId ?? '')
  if (!isValidMcpServerId(id)) {
    await showAlertDialog(t('mcp.edit.idInvalid'), t('mcp.edit.saveFailed'))
    return
  }
  if (props.createMode && isReservedMcpServerId(id)) {
    await showAlertDialog(t('mcp.edit.idReserved', { id: escapeHtml(id) }), t('mcp.edit.saveFailed'))
    return
  }
  if (!isHttpUrl(values.url.trim())) {
    await showAlertDialog(t('mcp.edit.urlInvalid'), t('mcp.edit.saveFailed'))
    return
  }

  saving = true
  try {
    if (props.createMode && (await mcpServerExists(id))) {
      await showAlertDialog(t('mcp.edit.idExists', { id: escapeHtml(id) }), t('mcp.edit.saveFailed'))
      return
    }
    await putMcpServer(id, toMcpServerUpdate(values, server.value))
    dirty.value = false
    void showToast(t('mcp.edit.saved', { id: escapeHtml(id) }))
    props.f7router.back('/settings/mcp-servers/', { force: true })
  } catch (err) {
    await showAlertDialog(escapeHtml(await mcpErrorMessage(err)), t('mcp.edit.saveFailed'))
  } finally {
    saving = false
  }
}

async function remove() {
  const id = props.serverId
  if (!id) return
  const question = t('mcp.servers.deleteConfirm', { id: escapeHtml(id) })
  if (!(await showConfirmDialog(question, t('mcp.servers.deleteTitle')))) return
  try {
    await deleteMcpServer(id)
    dirty.value = false
    void showToast(t('mcp.servers.deleted', { id: escapeHtml(id) }))
    props.f7router.back('/settings/mcp-servers/', { force: true })
  } catch (err) {
    await showAlertDialog(escapeHtml(await mcpErrorMessage(err)), t('mcp.servers.actionFailed'))
  }
}
</script>

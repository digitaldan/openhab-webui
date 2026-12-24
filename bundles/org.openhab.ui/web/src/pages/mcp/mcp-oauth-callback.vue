<template>
  <f7-page
    no-navbar
    no-toolbar
    no-swipeback
    class="mcp-oauth-callback-page"
    @page:beforein="onPageBeforeIn"
    @page:beforeout="onPageBeforeOut">
    <f7-block class="block-narrow mcp-oauth-callback text-align-center">
      <f7-preloader v-if="state === 'working'" :size="48" />
      <f7-icon v-else-if="state === 'success'" f7="checkmark_alt_circle" color="green" size="64" />
      <f7-icon v-else f7="exclamationmark_triangle" color="red" size="64" />
      <p>{{ sentence }}</p>
      <f7-button v-if="state === 'failure'" large color="theme-alt" @click="closeWindow">
        {{ t('dialogs.close') }}
      </f7-button>
    </f7-block>
  </f7-page>
</template>

<style lang="stylus">
.mcp-oauth-callback-page
  .mcp-oauth-callback
    margin-top 15vh
    p
      font-size 1.1rem
</style>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { Router } from 'framework7'
import { f7 } from 'framework7-vue'
import { useI18n } from 'vue-i18n'

import { ApiError, isUnauthorized } from '@/js/hey-api'
import { loadLocaleMessages } from '@/js/i18n'
import { MCP_OAUTH_CALLBACK_PATH, announceMcpLogin, finishMcpLogin, mcpErrorMessage, mcpOAuthCallbackParams } from '@/js/openhab/mcp'
import { useUIOptionsStore } from '@/js/stores/useUIOptionsStore'

// --- Constants/Store/Types ---
const { t, mergeLocaleMessage } = useI18n({ useScope: 'local' })

// --- Defines ---
const props = defineProps<{
  f7route: Router.Route
  f7router: Router.Router
}>()

// --- State/Data ---
const state = ref<'working' | 'success' | 'failure' | 'noLogin'>('working')
const serverId = ref<string>('')
const failureMessage = ref<string>('')
const signInRequired = ref<boolean>(false)

// --- Computed ---
const sentence = computed(() => {
  switch (state.value) {
    case 'working':
      return t('mcp.callback.working')
    case 'success':
      return t('mcp.callback.success', { id: serverId.value })
    case 'noLogin':
      return t('mcp.callback.noLogin')
    default:
      return signInRequired.value ? t('mcp.callback.signIn') : t('mcp.callback.failure', { message: failureMessage.value })
  }
})

// --- Lifecycle hooks ---
onMounted(async () => {
  void loadLocaleMessages('mcp', mergeLocaleMessage)

  const params = mcpOAuthCallbackParams(new URL(props.f7route.url, window.location.origin).search)
  if (!params.state) {
    state.value = 'noLogin'
    return
  }

  try {
    const server = await finishMcpLogin(params)
    serverId.value = server.id
    state.value = 'success'
    announceMcpLogin({ ok: true, serverId: server.id })
    window.close()
  } catch (err) {
    signInRequired.value = isUnauthorized(err) || (err instanceof ApiError && err.response.status === 403)
    failureMessage.value = await mcpErrorMessage(err)
    state.value = 'failure'
    announceMcpLogin({ ok: false, message: failureMessage.value })
  }
})

// --- Methods ---
function onPageBeforeIn() {
  // The code works only once, so a reload must not send it again. Before this event the router would put it back.
  props.f7router.updateCurrentUrl(MCP_OAUTH_CALLBACK_PATH)
  // The page is shown in a small login window, so leave out the sidebar
  f7.panel.get('left')?.disableVisibleBreakpoint()
}

function onPageBeforeOut() {
  if (!useUIOptionsStore().visibleBreakpointDisabled) f7.panel.get('left')?.enableVisibleBreakpoint()
}

function closeWindow() {
  window.close()
}
</script>

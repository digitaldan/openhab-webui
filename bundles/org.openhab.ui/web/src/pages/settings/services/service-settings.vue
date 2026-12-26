<template>
  <f7-page ref="service-settings-page" @page:afterin="onPageAfterIn" @page:beforeout="onPageBeforeOut">
    <f7-navbar>
      <oh-nav-content
        :title="service.label + dirtyIndicator"
        back-link="Settings"
        back-link-url="/settings/"
        :save-link="`Save${$device.desktop ? ' (Ctrl-S)' : ''}`"
        @save="save()"
        :f7router />
    </f7-navbar>
    <f7-block v-if="configDescriptions && config" form class="block-narrow">
      <f7-col>
        <config-sheet
          :parameter-groups="configDescriptions.parameterGroups"
          :parameters="configDescriptions.parameters"
          :configuration="config"
          :set-empty-config-as-null="true" />
      </f7-col>
    </f7-block>
  </f7-page>
</template>

<script>
import { nextTick } from 'vue'
import { f7 } from 'framework7-vue'

import fastDeepEqual from 'fast-deep-equal/es6'
import cloneDeep from 'lodash/cloneDeep'

import ConfigSheet from '@/components/config/config-sheet.vue'
import { showToast } from '@/js/dialog-promises'
import { ASSISTANT_ACCESS_PATH, ASSISTANT_ACCESS_SERVICE_ID } from '@/js/openhab/assistant-access'
import { useDirty } from '@/pages/useDirty'

export default {
  components: {
    ConfigSheet
  },
  props: {
    serviceId: String,
    f7router: Object
  },
  setup() {
    const { dirty, dirtyIndicator } = useDirty('service-settings-page')
    return { dirty, dirtyIndicator }
  },
  data() {
    return {
      service: {},
      configDescriptions: null,
      config: null,
      savedConfig: {},
      loading: true,
      ownPage: null,
      pageIn: false
    }
  },
  watch: {
    config: {
      handler: function () {
        if (!this.loading) {
          this.dirty = !fastDeepEqual(this.config, this.savedConfig)
        }
      },
      deep: true
    }
  },
  methods: {
    save() {
      this.$oh.api.put('/rest/services/' + this.serviceId + '/config', this.config).then(() => {
        showToast('Saved')
      })
      if (this.serviceId === 'org.openhab.i18n') {
        f7.emit('sidebarRefresh', this.config.locale)
      }
      this.savedConfig = cloneDeep(this.config)
      this.dirty = false
      this.f7router.back()
    },
    onPageAfterIn() {
      this.pageIn = true
      this.openOwnPage()
      if (window) {
        window.addEventListener('keydown', this.keyDown)
      }
    },
    onPageBeforeOut() {
      this.pageIn = false
      if (window) {
        window.removeEventListener('keydown', this.keyDown)
      }
    },
    openOwnPage() {
      // the router can only replace this page while it is the one shown
      if (this.ownPage && this.pageIn) this.f7router.navigate(this.ownPage, { reloadCurrent: true })
    },
    keyDown(ev) {
      if (ev.keyCode === 83 && (ev.ctrlKey || ev.metaKey) && !(ev.altKey || ev.shiftKey)) {
        this.save()
        ev.stopPropagation()
        ev.preventDefault()
      }
    }
  },
  created() {
    this.$oh.api.get('/rest/services/' + this.serviceId).then((data) => {
      // This service has its own page, which asks before full access is turned on. The ID in the answer tells which
      // service the address leads to.
      if (data.id === ASSISTANT_ACCESS_SERVICE_ID) {
        this.ownPage = ASSISTANT_ACCESS_PATH
        this.openOwnPage()
        return
      }
      this.service = data

      if (this.service.configDescriptionURI) {
        this.$oh.api.get('/rest/config-descriptions/' + this.service.configDescriptionURI).then((data2) => {
          this.configDescriptions = data2

          this.$oh.api.get('/rest/services/' + this.serviceId + '/config').then((data3) => {
            this.config = data3
            this.savedConfig = cloneDeep(this.config)
            nextTick(() => {
              this.loading = false
            })
          })
        })
      }
    })
  }
}
</script>

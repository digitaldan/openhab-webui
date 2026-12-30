import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'

import { useUIOptionsStore } from './useUIOptionsStore'

vi.mock('framework7-vue', () => ({ f7: {}, f7ready: () => {} }))

const KEY = 'openhab.ui:assist.llmtools.excluded'
const OLD_KEY = 'openhab.ui:assist.llmtools.selected'

describe('assistExcludedLlmTools', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('excludes nothing when nothing is stored', () => {
    expect(useUIOptionsStore().assistExcludedLlmTools).toEqual([])
  })

  it('reads stored exclusions', () => {
    localStorage.setItem(KEY, 'a,b')
    expect(useUIOptionsStore().assistExcludedLlmTools).toEqual(['a', 'b'])
  })

  it('reads a stored empty value as nothing excluded', () => {
    localStorage.setItem(KEY, '')
    expect(useUIOptionsStore().assistExcludedLlmTools).toEqual([])
  })

  it('stores added and removed exclusions', async () => {
    const store = useUIOptionsStore()
    store.assistExcludedLlmTools = ['a']
    await nextTick()
    expect(localStorage.getItem(KEY)).toBe('a')

    store.assistExcludedLlmTools.push('b')
    await nextTick()
    expect(localStorage.getItem(KEY)).toBe('a,b')

    store.assistExcludedLlmTools = ['b']
    await nextTick()
    expect(localStorage.getItem(KEY)).toBe('b')

    setActivePinia(createPinia())
    expect(useUIOptionsStore().assistExcludedLlmTools).toEqual(['b'])

    useUIOptionsStore().assistExcludedLlmTools = []
    await nextTick()
    setActivePinia(createPinia())
    expect(useUIOptionsStore().assistExcludedLlmTools).toEqual([])
  })

  it('removes the old selection on load without using it', () => {
    localStorage.setItem(OLD_KEY, 'a,b')
    expect(useUIOptionsStore().assistExcludedLlmTools).toEqual([])
    expect(localStorage.getItem(OLD_KEY)).toBeNull()
  })
})

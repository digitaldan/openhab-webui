import { describe, expect, it } from 'vitest'

import { llmToolsToSend, toggleExcludedTool } from './llm-tool-selection'

describe('toggleExcludedTool', () => {
  it('turns a tool off', () => {
    expect(toggleExcludedTool(['a'], 'b')).toEqual(['a', 'b'])
  })

  it('turns a tool back on and keeps the others off', () => {
    expect(toggleExcludedTool(['a', 'b', 'c'], 'b')).toEqual(['a', 'c'])
  })
})

describe('llmToolsToSend', () => {
  it('leaves the list out when nothing is turned off', () => {
    expect(llmToolsToSend(['a', 'b'], [])).toBeUndefined()
  })

  it('sends the listed tools that are on', () => {
    expect(llmToolsToSend(['a', 'b', 'c'], ['b', 'gone'])).toEqual(['a', 'c'])
  })

  it('sends an empty list when every listed tool is off', () => {
    expect(llmToolsToSend(['a', 'b'], ['a', 'b'])).toEqual([])
  })
})

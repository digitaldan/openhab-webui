/**
 * Turns a tool off, or back on if it is already off.
 *
 * @param excluded IDs of the tools turned off
 * @param id ID of the tool to toggle
 * @returns the new list of tools turned off
 */
export function toggleExcludedTool(excluded: string[], id: string): string[] {
  return excluded.includes(id) ? excluded.filter((e) => e !== id) : [...excluded, id]
}

/**
 * Returns the tool IDs to send with an interpretation request.
 *
 * @param toolIds IDs of the listed tools
 * @param excluded IDs of the tools turned off
 * @returns `undefined` for all tools, otherwise the listed tools that are on, empty for none
 */
export function llmToolsToSend(toolIds: string[], excluded: string[]): string[] | undefined {
  if (!excluded.length) return undefined
  return toolIds.filter((id) => !excluded.includes(id))
}

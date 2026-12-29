/**
 * Who may use the tools of assistants, and the users assigned to microphones.
 *
 * Some REST endpoints are not in the generated client yet, so these requests are made with the client directly.
 */
import { type Trigger, getRuleById, updateRule } from '@/api'
import { client } from '@/api/client.gen'
import type { McpServer } from '@/js/openhab/mcp'

/** The route of the page that changes the access. */
export const AI_TOOLS_PATH = '/settings/ai-tools/'

/** Who may use a group of tools, from the narrowest access to the widest. */
export const TOOL_ACCESS_VALUES = ['OFF', 'ADMINISTRATORS', 'USERS', 'EVERYONE'] as const

export type ToolAccess = (typeof TOOL_ACCESS_VALUES)[number]

export interface GroupTool {
  uid: string
  label: string
  effect: string
  /** The tool's own access. Core leaves the field out if the access of the group applies. */
  access?: ToolAccess | null
  /** Whether the tool's own access can be set with `setToolAccess`. The one of a rule is in the rule. */
  accessEditable?: boolean
}

export interface ToolGroup {
  uid: string
  label: string
  description: string
  /** The title of the box for the group, such as the name of its add-on. Core leaves it out for the general groups. */
  section?: string | null
  access: ToolAccess
  defaultAccess: ToolAccess
  /** Only OFF and ADMINISTRATORS are possible. */
  administratorsOnly: boolean
  /** A tool of the group can have its own access. */
  toolAccess: boolean
  tools: GroupTool[]
}

/** The group of the rules that can be used as a tool. */
export const RULE_GROUP = 'rule-tools'
const THING_GROUP_PREFIX = 'thing-actions.'
const MCP_SERVER_GROUP_PREFIX = 'mcp.'
const RULE_TOOL_PREFIX = 'rule:'
export const RULE_TOOL_TRIGGER = 'core.ToolCallTrigger'

/** Groups that let others do more than most administrators expect, so the page asks before more users get access. */
const ASK_BEFORE_WIDER_ACCESS = ['unshared-items', 'rest-api'] as const

export interface AudioSourceUser {
  id: string
  label: string
  /** The assigned user. Core leaves the field out if there is none. */
  user?: string | null
  available: boolean
}

export interface AssignableUser {
  name: string
  admin: boolean
}

export interface AudioSourceUsers {
  sources: AudioSourceUser[]
  users: AssignableUser[]
}

export async function getToolGroups(): Promise<ToolGroup[]> {
  return client.request<{ 200: ToolGroup[] }, unknown, true, 'data'>({
    method: 'GET',
    url: '/tools/groups',
    responseStyle: 'data',
    throwOnError: true
  })
}

export async function setToolGroupAccess(uid: string, access: ToolAccess): Promise<void> {
  await client.request<{ 200: unknown }, unknown, true, 'data'>({
    method: 'PUT',
    url: '/tools/groups/{uid}/access',
    path: { uid },
    body: access,
    bodySerializer: null,
    headers: { 'Content-Type': 'text/plain' },
    responseStyle: 'data',
    throwOnError: true
  })
}

/** Sets the access of a tool itself, or null to use the one of its group. */
export async function setToolAccess(uid: string, access: ToolAccess | null): Promise<void> {
  await client.request<{ 200: unknown }, unknown, true, 'data'>({
    method: access ? 'PUT' : 'DELETE',
    url: '/tools/{uid}/access',
    path: { uid },
    ...(access ? { body: access, bodySerializer: null, headers: { 'Content-Type': 'text/plain' } } : {}),
    responseStyle: 'data',
    throwOnError: true
  })
}

/** Whether a group is for the actions of a Thing. */
export function isThingGroup(group: ToolGroup): boolean {
  return group.uid.startsWith(THING_GROUP_PREFIX)
}

/** A line of a box. An MCP server that was just added may not have a group yet. */
export interface ToolGroupRow {
  key: string
  group?: ToolGroup
  server?: McpServer
}

export interface ToolGroupSection {
  kind: 'core' | 'rules' | 'servers' | 'addon' | 'things'
  title: string | null
  rows: ToolGroupRow[]
}

const SECTION_ORDER: ToolGroupSection['kind'][] = ['core', 'rules', 'servers', 'addon', 'things']

function sectionKind(group: ToolGroup): ToolGroupSection['kind'] {
  if (group.uid === RULE_GROUP) return 'rules'
  if (isThingGroup(group)) return 'things'
  return group.section ? 'addon' : 'core'
}

/**
 * Returns the boxes to show.
 *
 * @param servers the MCP servers, which have a box even if there are none yet, or null if openHAB cannot connect to any
 */
export function toolGroupSections(groups: ToolGroup[], servers: McpServer[] | null): ToolGroupSection[] {
  const serverGroups = new Map((servers ?? []).map((server) => [MCP_SERVER_GROUP_PREFIX + server.id, server]))
  const sections = new Map<string | null, ToolGroupSection>()
  for (const group of groups) {
    if (serverGroups.has(group.uid)) continue
    const title = group.section ?? null
    const section = sections.get(title) ?? { kind: sectionKind(group), title, rows: [] }
    section.rows.push({ key: group.uid, group })
    sections.set(title, section)
  }
  const result = [...sections.values()]
  if (servers) {
    const rows = [...serverGroups].map(([key, server]) => ({ key, server, group: groups.find((group) => group.uid === key) }))
    result.push({ kind: 'servers', title: null, rows })
  }
  return result.sort((a, b) => SECTION_ORDER.indexOf(a.kind) - SECTION_ORDER.indexOf(b.kind))
}

/** Returns the values that can be chosen for a group, in the order they are offered. */
export function accessValues(group?: ToolGroup): ToolAccess[] {
  return group?.administratorsOnly ? ['OFF', 'ADMINISTRATORS'] : ['OFF', 'EVERYONE', 'USERS', 'ADMINISTRATORS']
}

/** Returns the key of the text to confirm before a group gets the given access, or null if there is nothing to confirm. */
export function accessQuestion(group: ToolGroup, access: ToolAccess) {
  if (TOOL_ACCESS_VALUES.indexOf(access) <= TOOL_ACCESS_VALUES.indexOf(group.access)) return null
  if (group.administratorsOnly) return 'access.confirm.administratorsOnly'
  if (isThingGroup(group)) return 'access.confirm.thing-actions'
  const uid = ASK_BEFORE_WIDER_ACCESS.find((value) => value === group.uid)
  return uid ? (`access.confirm.${uid}` as const) : null
}

/** Whether a tool is open to more users than the given access allows, as it has a wider access of its own. */
export function hasWiderAccess(tool: GroupTool, access: ToolAccess): boolean {
  return !!tool.access && TOOL_ACCESS_VALUES.indexOf(tool.access) > TOOL_ACCESS_VALUES.indexOf(access)
}

/** Returns the UID of the rule that provides a tool, or null if the tool is not a rule. */
export function toolRuleUID(tool: GroupTool): string | null {
  return tool.uid.startsWith(RULE_TOOL_PREFIX) ? tool.uid.slice(RULE_TOOL_PREFIX.length) : null
}

const isToolTrigger = (trigger: Trigger) => trigger.type === RULE_TOOL_TRIGGER

/** Whether the access of a rule can be changed. Rules from files cannot be edited. */
export async function canSetRuleAccess(ruleUID: string): Promise<boolean> {
  const rule = await getRuleById({ ruleUID }, { throwOnError: true })
  return rule.editable && rule.triggers.some(isToolTrigger)
}

/**
 * Sets the access of a rule that can be called as a tool. The rule is read right before, so that no other change of it
 * is lost.
 *
 * @param access the access, or null to use the one of the group
 * @returns false if the rule cannot be edited or is no longer a tool
 */
export async function setRuleAccess(ruleUID: string, access: ToolAccess | null): Promise<boolean> {
  const rule = await getRuleById({ ruleUID }, { throwOnError: true })
  // core only uses the first one
  const trigger = rule.triggers.find(isToolTrigger)
  if (!rule.editable || !trigger) return false
  const configuration: Record<string, unknown> = { ...trigger.configuration }
  if (access) configuration.access = access
  else delete configuration.access
  trigger.configuration = configuration as Trigger['configuration']
  await updateRule({ ruleUID, rule }, { throwOnError: true })
  return true
}

export async function getAudioSourceUsers(): Promise<AudioSourceUsers> {
  return client.request<{ 200: AudioSourceUsers }, unknown, true, 'data'>({
    method: 'GET',
    url: '/voice/audiosources/users',
    responseStyle: 'data',
    throwOnError: true
  })
}

/** Assigns a user to a microphone, or removes the assigned one if `user` is empty. */
export async function setAudioSourceUser(id: string, user: string): Promise<void> {
  await client.request<{ 200: unknown }, unknown, true, 'data'>({
    method: user ? 'PUT' : 'DELETE',
    url: '/voice/audiosources/{id}/user',
    path: { id },
    ...(user ? { body: user, bodySerializer: null, headers: { 'Content-Type': 'text/plain' } } : {}),
    responseStyle: 'data',
    throwOnError: true
  })
}

/** The microphones whose assigned user is an administrator. */
export function adminSources({ sources, users }: AudioSourceUsers): AudioSourceUser[] {
  const admins = new Set(users.filter((user) => user.admin).map((user) => user.name))
  return sources.filter((source) => source.user && admins.has(source.user))
}

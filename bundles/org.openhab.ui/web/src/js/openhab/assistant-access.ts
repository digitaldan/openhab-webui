/**
 * Who may use the tools of assistants, and the users assigned to microphones.
 *
 * Some REST endpoints are not in the generated client yet, so these requests are made with the client directly.
 */
import { type Trigger, getRuleById, updateRule } from '@/api'
import { client } from '@/api/client.gen'

/** The route of the page that changes the access. */
export const ASSISTANT_ACCESS_PATH = '/settings/assistant-access'

/** Who may use a group of tools, from the narrowest access to the widest. */
export const TOOL_ACCESS_VALUES = ['OFF', 'ADMINISTRATORS', 'USERS', 'EVERYONE'] as const

export type ToolAccess = (typeof TOOL_ACCESS_VALUES)[number]

export interface GroupTool {
  uid: string
  label: string
  effect: string
  /** The tool's own access. Core leaves the field out if the access of the group applies. */
  access?: ToolAccess | null
}

export interface ToolGroup {
  uid: string
  label: string
  description: string
  /** The name of the add-on that provides the group. Core leaves the field out for its own groups. */
  section?: string | null
  access: ToolAccess
  defaultAccess: ToolAccess
  /** Only OFF and ADMINISTRATORS are possible. */
  administratorsOnly: boolean
  /** A tool of the group can have its own access. */
  toolAccess: boolean
  tools: GroupTool[]
}

const RULE_TOOL_PREFIX = 'rule:'
const RULE_TOOL_TRIGGER = 'core.ToolCallTrigger'

/** Groups that let others do more than most administrators expect, so the page asks before more users get access. */
const ASK_BEFORE_WIDER_ACCESS = ['unshared-items', 'thing-actions', 'rest-api'] as const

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

/** Returns the values that can be chosen for a group, in the order they are offered. */
export function accessValues(group?: ToolGroup): ToolAccess[] {
  return group?.administratorsOnly ? ['OFF', 'ADMINISTRATORS'] : ['OFF', 'EVERYONE', 'USERS', 'ADMINISTRATORS']
}

/** Returns the key of the text to confirm before a group gets the given access, or null if there is nothing to confirm. */
export function accessQuestion(group: ToolGroup, access: ToolAccess) {
  if (TOOL_ACCESS_VALUES.indexOf(access) <= TOOL_ACCESS_VALUES.indexOf(group.access)) return null
  if (group.administratorsOnly) return 'access.confirm.administratorsOnly'
  const uid = ASK_BEFORE_WIDER_ACCESS.find((value) => value === group.uid)
  return uid ? (`access.confirm.${uid}` as const) : null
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

/**
 * What assistants may do, and the users assigned to microphones.
 *
 * The REST endpoints are not in the generated client yet, so the requests are made with the client directly.
 */
import { getServiceConfig, updateServiceConfig } from '@/api'
import { client } from '@/api/client.gen'

export const ASSISTANT_ACCESS_SERVICE_ID = 'org.openhab.assistantaccess'

/** The route of the page that changes the settings of the service. */
export const ASSISTANT_ACCESS_PATH = '/settings/assistant-access'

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

export async function getFullAccess(): Promise<boolean> {
  const config = await getServiceConfig({ serviceId: ASSISTANT_ACCESS_SERVICE_ID }, { throwOnError: true })
  const value = config?.fullAccess
  return value === true || value === 'true'
}

export async function setFullAccess(fullAccess: boolean): Promise<void> {
  await updateServiceConfig({ serviceId: ASSISTANT_ACCESS_SERVICE_ID, body: { fullAccess } }, { throwOnError: true })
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

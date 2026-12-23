/** What the server could do last time, so that the popup can draw its final list at once. */
import type { Schema } from '@quickassist/shared-types'

export type TaskType = Schema<'TaskType'>
export type AssistantConfig = Schema<'AssistantConfig'>

const KEY = 'qa-ready'

export const lastReady = () => (localStorage.getItem(KEY) ?? '').split(',') as TaskType[]
export const rememberReady = (ready: TaskType[]) => localStorage.setItem(KEY, ready.join(','))

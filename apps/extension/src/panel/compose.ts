/** Turns what the user chose into a request. The panel's components never build request bodies themselves. */
import type { Schema } from '@quickassist/shared-types'
import { getSession } from '@/api/session'
import { IMAGE_ACTIONS, type ImagePreset } from '@/shared/image-actions'
import type { SelectedText } from '@/shared/intents'
import { TEXT_ACTIONS, type TextAction } from '@/shared/text-actions'
import type { Outgoing } from './chat'
import type { Picture } from './images'
import { maxContext } from './query'

const PATH = '/answer/text/stream'

/** Text from a page or the clipboard that waits for a question. */
export type Excerpt = SelectedText & {
  kind: Schema<'SourceKind'>
  /** Characters of the whole page, when not all of it is here. */
  total?: number
}

const NO_DETAILS = { action: 'ASK', note: '', response_style: 'BALANCED', target_language: null, source: null, images: [] as [] } as const

export function targetLanguage() {
  const session = getSession()
  return session.status === 'signed-in' ? session.user.preferences.target_language : 'English'
}

export function question(text: string): Outgoing {
  return { path: PATH, body: { message: text }, content: text, details: NO_DETAILS }
}

/** An action on the excerpt, or on the typed text when there is none. `ASK` is the user's own question. */
export function aboutText(action: TextAction, excerpt: Excerpt | null, text = ''): Outgoing {
  if (action === 'ASK' && !excerpt) return question(text)
  const material: Excerpt = excerpt ?? { kind: 'PASTED', text, title: '', url: '' }
  // The same shape as the backend stores, so the message looks the same now and after a reload.
  const source = { kind: material.kind, text: material.text.slice(0, maxContext()), title: material.title, url: material.url, surrounding: material.surrounding ?? '' }
  const words = excerpt ? text : ''
  const request = action === 'ASK' ? '' : TEXT_ACTIONS[action].request.replace('{language}', targetLanguage())
  return {
    path: PATH,
    body: { action, message: words, source },
    content: [request, words].filter(Boolean).join('\n\n'),
    details: { ...NO_DETAILS, action, note: words, source },
  }
}

/** An action on the pictures, or the user's own question. Without either, the backend explains what they show. */
export function aboutPictures(action: ImagePreset | null, pictures: Picture[], text = ''): Outgoing {
  const preset = action ?? (text ? null : 'DESCRIBE')
  return {
    path: '/answer/image',
    body: { action: preset, message: text, images: pictures.map(({ dataUrl, name }) => ({ data: dataUrl, name })), stream: true },
    content: [preset && IMAGE_ACTIONS[preset].request, text].filter(Boolean).join('\n\n'),
    details: { ...NO_DETAILS, action: preset ?? 'ASK', note: preset ? text : '' },
    images: pictures.map(({ dataUrl, name, width, height }) => ({ src: dataUrl, name, width, height })),
  }
}

/** Headings of a page carry marks for the model that a reader does not need. */
export const withoutMarks = (text: string) => text.replace(/^#{1,6} /gm, '')

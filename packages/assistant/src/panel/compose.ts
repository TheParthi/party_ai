/** Turns what the user chose into a request. The panel's components never build request bodies themselves. */
import type { Schema } from '@quickassist/shared-types'
import { getSession } from '@/api/session'
import { CODE_ACTIONS, type CodePreset } from '@/shared/code-actions'
import { IMAGE_ACTIONS, type ImagePreset } from '@/shared/image-actions'
import type { SelectedText, SelectionAction } from '@/shared/intents'
import { KINDS, type QuestionKind } from '@/shared/kinds'
import { looksLikeCode, TEXT_ACTIONS, type TextAction } from '@/shared/text-actions'
import type { Outgoing } from './chat'
import type { Picture } from './images'
import { codingLanguages, maxContext } from './query'

const PATH = '/answer/text/stream'

/** Text from a page or the clipboard that waits for a question. */
export type Excerpt = SelectedText & {
  kind: Schema<'SourceKind'>
  /** Characters of the whole page, when not all of it is here. */
  total?: number
}

const NO_DETAILS = { action: 'ASK', note: '', response_style: 'BALANCED', target_language: null, source: null, images: [] as [], error_output: '', language: null, level: null, code_only: false, code_style: null, code_order: null, kind: null, kind_chosen: false } as const

export const targetLanguage = () => preferences()?.target_language ?? 'English'

export function question(text: string): Outgoing {
  return { path: PATH, body: { message: text }, content: text, details: NO_DETAILS }
}

/** The same shape as the backend stores, so the message looks the same now and after a reload. */
const asSource = ({ kind, text, title, url, surrounding = '' }: Excerpt) => ({ kind, text: text.slice(0, maxContext()), title, url, surrounding })

/** The server finds out what the text is and answers it in the way that suits it. */
export function toAnswer(excerpt: Excerpt | null, text = ''): Outgoing {
  const source = asSource(excerpt ?? { kind: 'PASTED', text, title: '', url: '' })
  const words = excerpt ? text : ''
  return {
    path: '/answer/auto',
    body: { message: words, source, stream: true },
    content: [KINDS.GENERAL.request, words].filter(Boolean).join('\n\n'),
    details: { ...NO_DETAILS, action: 'ANSWER', note: words, source },
  }
}

/** How a question looks once it is known what it is answered as. The backend stores the same. */
export function asKind(kind: QuestionKind, shown: string, details: Schema<'AskDetails'>) {
  const { action, request } = KINDS[kind]
  const { source } = details
  const isPlain = !source && (details.action === 'ASK' || details.action === 'ANSWER')
  const words = isPlain ? shown : details.note
  const line = request.replace('{language}', details.language ?? '').replace('{target}', targetLanguage())
  const next = { ...details, action, kind }
  if (source || action === 'SOLVE') return { content: [line, words].filter(Boolean).join('\n\n'), details: { ...next, note: words } }
  // What was typed is either the question itself or the text to work on.
  if (action === 'ANSWER') return { content: words, details: { ...next, note: '' } }
  const isCode = action === 'DEBUG' || action === 'EXPLAIN'
  return { content: line, details: { ...next, note: '', source: asSource({ kind: isCode ? 'CODE' : 'PASTED', text: words, title: '', url: '' }) } }
}

/** What a shortcut, a menu entry or a button beside a selection asks for. */
export function aboutSelection(action: Exclude<SelectionAction, 'ASK'>, excerpt: Excerpt): Outgoing {
  if (action === 'ANSWER') return toAnswer(excerpt)
  if (action === 'SOLVE' || action === 'DEBUG') return aboutCode(action, { code: excerpt, errorText: '', text: '' })
  return aboutText(action, excerpt)
}

/** An action on the excerpt, or on the typed text when there is none. `ASK` is the user's own question. */
export function aboutText(action: TextAction, excerpt: Excerpt | null, text = ''): Outgoing {
  if (action === 'ASK' && !excerpt) return question(text)
  const source = asSource(excerpt ?? { kind: 'PASTED', text, title: '', url: '' })
  const words = excerpt ? text : ''
  const request = action === 'ASK' ? '' : TEXT_ACTIONS[action].request.replace('{language}', targetLanguage())
  return {
    path: PATH,
    body: { action, message: words, source },
    content: [request, words].filter(Boolean).join('\n\n'),
    details: { ...NO_DETAILS, action, note: words, source },
  }
}

const preferences = () => {
  const session = getSession()
  return session.status === 'signed-in' ? session.user.preferences : null
}

/** The user's choice, as long as the administrator still offers it. */
export function programmingLanguage() {
  const offered = codingLanguages()
  return offered.find((name) => name === preferences()?.programming_language) ?? offered[0] ?? null
}

type Material = { code: Excerpt | null; errorText: string; text: string }

/** An action on a problem or on code, or the user's own question about it. Typed text is the material when nothing is attached. */
export function aboutCode(action: CodePreset | 'ASK', { code, errorText, text }: Material): Outgoing {
  const kind = action === 'CODE_ONLY' ? 'SOLVE' : action
  const solves = kind === 'SOLVE'
  // A question or a problem that was typed is the user's own words. Typed code is material.
  const typedCode = !code && !errorText && text && !solves && kind !== 'ASK'
  const material: Excerpt | null = typedCode ? { kind: 'CODE', text, title: '', url: '' } : code
  const words = typedCode ? '' : text
  const isCode = !solves && (kind !== 'ASK' || material?.kind === 'CODE' || looksLikeCode(material?.text ?? ''))
  const source = material && asSource(isCode ? { ...material, kind: 'CODE' } : material)
  // Code speaks for itself. The chosen language is for what is still to be written.
  const language = solves || !source ? programmingLanguage() : null
  const { path, request } = kind === 'ASK' ? { path: '/answer/code', request: '' } : CODE_ACTIONS[kind]
  return {
    path,
    body: {
      message: words,
      source,
      language,
      stream: true,
      ...(path === '/answer/code' && { action: kind, code_only: action === 'CODE_ONLY' }),
      error_output: errorText,
    },
    content: [request.replace('{language}', language ?? ''), words].filter(Boolean).join('\n\n'),
    details: {
      ...NO_DETAILS,
      action: kind,
      note: kind === 'ASK' ? '' : words,
      source,
      language,
      level: preferences()?.code_level ?? null,
      code_style: preferences()?.code_style ?? null,
      code_only: action === 'CODE_ONLY',
      error_output: errorText,
    },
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

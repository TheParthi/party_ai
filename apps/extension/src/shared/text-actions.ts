/** What can be done with a text. The instructions behind each action live in the backend. */
import type { Schema } from '@quickassist/shared-types'

export type TextAction = Schema<'TextAction'>

type Definition = {
  label: string
  /** How the request reads in the conversation. The backend stores the same words. */
  request: string
}

export const TEXT_ACTIONS: Record<Exclude<TextAction, 'ASK'>, Definition> = {
  EXPLAIN: { label: 'Explain', request: 'Explain this text.' },
  SUMMARIZE: { label: 'Summarize', request: 'Summarize this text.' },
  KEY_POINTS: { label: 'Key points', request: 'List the key points of this text.' },
  NOTES: { label: 'Notes', request: 'Turn this text into structured notes.' },
  EXPLAIN_TECHNICAL: { label: 'Explain by example', request: 'Explain this technical documentation.' },
  EXPLAIN_ERROR: { label: 'Explain the error', request: 'Explain this error message.' },
  EXPLAIN_PAGE: { label: 'Explain', request: 'Explain this web page.' },
  IMPROVE: { label: 'Improve', request: 'Improve the writing of this text.' },
  FIX_GRAMMAR: { label: 'Fix grammar', request: 'Correct the grammar of this text.' },
  REWRITE: { label: 'Rewrite', request: 'Rewrite this text.' },
  SIMPLIFY: { label: 'Simplify', request: 'Simplify this text.' },
  EXPAND: { label: 'Expand', request: 'Expand this text.' },
  TRANSLATE: { label: 'Translate', request: 'Translate this text into {language}.' },
}
export type Preset = keyof typeof TEXT_ACTIONS

export const GROUPS: { title: string; actions: Preset[] }[] = [
  { title: 'Understand', actions: ['EXPLAIN', 'SUMMARIZE', 'KEY_POINTS', 'NOTES', 'EXPLAIN_TECHNICAL', 'EXPLAIN_ERROR'] },
  { title: 'Write', actions: ['IMPROVE', 'FIX_GRAMMAR', 'REWRITE', 'SIMPLIFY', 'EXPAND', 'TRANSLATE'] },
]

const ERROR =
  /\b[A-Za-z]*(Error|Exception)\b:|\bTraceback \(most recent call last\)|^\s*at [\w$.<>]+ ?\(|\b(fatal|error)(\[\w+\])?:|\berror [A-Z]*\d{3,}\b|\bsegmentation fault\b|\bexit(ed with)? code [1-9]/im
const CODE = /[;{}]\s*$|=>|\b(function|const|def|class|import|return|public|void)\b.*[({:;]|<\/?\w+[^>]*>|^\s*(\$|npm|git|pip|curl) \w/m
const QUERY = /\b(select\b[\s\S]+?\bfrom|insert\s+into|create\s+table|update\s+\w+\s+set)\b/i
/** A traceback alone is an error. Code that merely mentions one is not. */
export const looksLikeError = (text: string) => ERROR.test(text.slice(0, 4_000)) && !/^\s*(def|class|import|public|function|#include)\b/m.test(text)
export const looksLikeCode = (text: string) => CODE.test(text.slice(0, 4_000)) || QUERY.test(text.slice(0, 4_000))
const OWN_WRITING = /^\s*(hi|hello|dear|hey|good (morning|afternoon|evening))\b/i

/** The few actions most likely wanted, worked out here from the look of the text. The rest is one click further. */
export function suggest(text: string, kind: Schema<'SourceKind'>): Preset[] {
  if (kind === 'PAGE') return ['EXPLAIN_PAGE', 'SUMMARIZE', 'KEY_POINTS']
  const start = text.slice(0, 4_000)
  if (ERROR.test(start)) return ['EXPLAIN_ERROR', 'TRANSLATE']
  if (CODE.test(start)) return ['EXPLAIN_TECHNICAL', 'SUMMARIZE']
  if (OWN_WRITING.test(start)) return ['IMPROVE', 'FIX_GRAMMAR', 'REWRITE']
  return ['EXPLAIN', 'SUMMARIZE', 'TRANSLATE']
}

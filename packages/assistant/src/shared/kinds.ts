/** What a text can be answered as. The server finds out which, and the user can change it. */
import type { Schema } from '@quickassist/shared-types'

export type QuestionKind = Schema<'QuestionKind'>

type Definition = {
  label: string
  /** What the server stores for a question of this kind: the action, and how it reads in the conversation. */
  action: string
  request: string
}

const ANSWER = { action: 'ANSWER', request: 'Answer this question.' }
const SOLVE = { action: 'SOLVE', request: 'Solve this problem in {language}.' }
export const KINDS: Record<QuestionKind, Definition> = {
  GENERAL: { ...ANSWER, label: 'General answer' },
  FACT: { ...ANSWER, label: 'Short fact' },
  ONE_MARK: { ...ANSWER, label: 'One mark' },
  TWO_MARK: { ...ANSWER, label: 'Two marks' },
  FIVE_MARK: { ...ANSWER, label: 'Five marks' },
  TEN_MARK: { ...ANSWER, label: 'Ten marks' },
  MATH: { ...ANSWER, label: 'Mathematics' },
  LOGIC: { ...ANSWER, label: 'Reasoning' },
  PROGRAMMING: { ...SOLVE, label: 'Program' },
  SQL: { ...SOLVE, label: 'SQL query' },
  DEBUGGING: { action: 'DEBUG', request: 'Find and fix the problem in this code.', label: 'Code to fix' },
  CODE_EXPLANATION: { action: 'EXPLAIN', request: 'Explain this code.', label: 'Code to explain' },
  SUMMARY: { action: 'SUMMARIZE', request: 'Summarize this text.', label: 'Summary' },
  TRANSLATION: { action: 'TRANSLATE', request: 'Translate this text into {target}.', label: 'Translation' },
}

export const KIND_GROUPS: { title: string; kinds: QuestionKind[] }[] = [
  { title: 'Question', kinds: ['GENERAL', 'FACT', 'MATH', 'LOGIC'] },
  { title: 'Exam answer', kinds: ['ONE_MARK', 'TWO_MARK', 'FIVE_MARK', 'TEN_MARK'] },
  { title: 'Code', kinds: ['PROGRAMMING', 'SQL', 'DEBUGGING', 'CODE_EXPLANATION'] },
  { title: 'Text', kinds: ['SUMMARY', 'TRANSLATION'] },
]

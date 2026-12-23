/** What can be done with a problem or with code. The instructions behind each action live in the backend. */
import { looksLikeCode, looksLikeError } from './text-actions'

export type CodePreset = 'SOLVE' | 'CODE_ONLY' | 'EXPLAIN' | 'DEBUG' | 'OPTIMIZE' | 'REVIEW' | 'TEST_CASES'

type Definition = {
  label: string
  /** How it reads in the conversation. The backend stores the same words. */
  request: string
  path: string
}

const SOLVE = { request: 'Solve this problem in {language}.', path: '/answer/code' }
export const CODE_ACTIONS: Record<CodePreset, Definition> = {
  SOLVE: { ...SOLVE, label: 'Solve' },
  CODE_ONLY: { ...SOLVE, label: 'Only the code' },
  EXPLAIN: { label: 'Explain', request: 'Explain this code.', path: '/answer/code' },
  DEBUG: { label: 'Fix', request: 'Find and fix the problem in this code.', path: '/answer/code/debug' },
  OPTIMIZE: { label: 'Optimize', request: 'Optimize this code.', path: '/answer/code' },
  REVIEW: { label: 'Review', request: 'Review this code.', path: '/answer/code/review' },
  TEST_CASES: { label: 'Test cases', request: 'Write test cases for this code.', path: '/answer/code/test-cases' },
}

export const CODE_GROUPS: { title: string; actions: CodePreset[] }[] = [
  { title: 'A problem', actions: ['SOLVE', 'CODE_ONLY'] },
  { title: 'Code', actions: ['EXPLAIN', 'DEBUG', 'OPTIMIZE', 'REVIEW', 'TEST_CASES'] },
]

/** The actions most likely wanted, from the look of the text. All of them are in the menu beside these. */
export function suggestForCode(text: string, hasError: boolean): CodePreset[] {
  if (hasError || looksLikeError(text)) return ['DEBUG', 'EXPLAIN']
  return looksLikeCode(text) ? ['EXPLAIN', 'DEBUG', 'REVIEW'] : ['SOLVE', 'CODE_ONLY']
}

const BLOCK = /^ {0,3}```[^\n]*\n([\s\S]*?)^ {0,3}```\s*$/gm

/** The program of an answer: its longest code block. */
export function mainCode(markdown: string) {
  const blocks = [...markdown.matchAll(BLOCK)].map((match) => match[1]!.trimEnd())
  return blocks.reduce((longest, block) => (block.length > longest.length ? block : longest), '')
}

/** A model often puts what it read into a code block. The fence is not part of the picture. */
export const withoutFence = (text: string) => text.trim().match(/^```[^\n]*\n([\s\S]*?)\n?```$/)?.[1] ?? text.trim()

/** The right-click menu. Chrome shows an entry only in the contexts listed for it. */
import type { SelectionAction } from '@/shared/intents'

export const MENU_OPEN = 'open'
export const MENU_CAPTURE = 'capture'
export const SELECTION_MENU: { id: SelectionAction; title: string }[] = [
  { id: 'ASK', title: 'Ask QuickAssist about this text' },
  { id: 'ANSWER', title: 'Answer this question' },
  { id: 'EXPLAIN', title: 'Explain this text' },
  { id: 'SUMMARIZE', title: 'Summarize this text' },
  { id: 'REWRITE', title: 'Rewrite this text' },
  { id: 'TRANSLATE', title: 'Translate this text' },
  { id: 'SOLVE', title: 'Write a program for this' },
  { id: 'DEBUG', title: 'Find the problem in this code' },
]

export async function createMenus() {
  await chrome.contextMenus.removeAll()
  for (const { id, title } of SELECTION_MENU) chrome.contextMenus.create({ id, title, contexts: ['selection'] })
  chrome.contextMenus.create({ id: MENU_OPEN, title: 'Open QuickAssist', contexts: ['page', 'link', 'image'] })
  chrome.contextMenus.create({ id: MENU_CAPTURE, title: 'Capture part of the page', contexts: ['page', 'image'] })
}

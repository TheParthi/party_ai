/** Reading from the page the user is looking at. Works only with `activeTab` or a permission for the site. */
import type { SelectedText } from './intents'
import { MAX_SELECTION_CHARS } from './messages'

export const NOT_ALLOWED =
  'Chrome has not given QuickAssist access to this page yet. Click the QuickAssist icon in the toolbar while the page is open, then try again.'
export const PROTECTED_PAGE =
  'Chrome does not let extensions read this page. Browser pages, the Chrome Web Store and some documents are protected.'

export class PageAccessError extends Error {}

const PROTECTED = /^(chrome|edge|about|devtools|chrome-extension|view-source|chrome-search):|^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore|microsoftedge\.microsoft\.com\/addons)/

export function accessProblem(url: string | undefined): PageAccessError {
  // Without permission Chrome hides the address, so an unknown address means "not allowed yet".
  return new PageAccessError(url && PROTECTED.test(url) ? PROTECTED_PAGE : NOT_ALLOWED)
}

export async function activeTab(windowId?: number): Promise<chrome.tabs.Tab> {
  const [tab] = await chrome.tabs.query({ active: true, ...(windowId === undefined ? { lastFocusedWindow: true } : { windowId }) })
  if (tab?.id === undefined) throw new PageAccessError('There is no page to read in this window.')
  return tab
}

export async function runInTab<T>(tab: chrome.tabs.Tab, func: () => T): Promise<T> {
  try {
    const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id! }, func })
    return result!.result as T
  } catch {
    throw accessProblem(tab.url)
  }
}

/** Runs inside the page, so it must not use anything from outside its own body. */
export function selectionInPage(): { text: string; title: string; url: string } {
  const active = document.activeElement
  let text = window.getSelection()?.toString() ?? ''
  if (!text && (active instanceof HTMLTextAreaElement || (active instanceof HTMLInputElement && active.type !== 'password'))) {
    text = active.value.slice(active.selectionStart ?? 0, active.selectionEnd ?? 0)
  }
  return { text: text.trim(), title: document.title.slice(0, 500), url: location.href.slice(0, 4_000) }
}

export async function readSelection(tab: chrome.tabs.Tab): Promise<SelectedText> {
  const found = await runInTab(tab, selectionInPage)
  return { ...found, text: found.text.slice(0, MAX_SELECTION_CHARS) }
}

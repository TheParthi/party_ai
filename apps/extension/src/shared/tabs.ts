/** Reading from the page the user is looking at. Works only with `activeTab` or a permission for the site. */
import type { PageText } from '@/platform'
import { MAX_SELECTION_CHARS, type SelectedText } from '@/shared/intents'
import { pageTextInPage, selectionInPage } from './page'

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

/** `func` runs inside the page. */
async function runInTab<Args extends unknown[], T>(tab: chrome.tabs.Tab, func: (...args: Args) => T, ...args: Args): Promise<T> {
  try {
    const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id! }, func, args })
    return result!.result as T
  } catch {
    throw accessProblem(tab.url)
  }
}

export async function readSelection(tab: chrome.tabs.Tab): Promise<SelectedText> {
  const found = await runInTab(tab, selectionInPage)
  return { ...found, text: found.text.slice(0, MAX_SELECTION_CHARS) }
}

export const readPage = (tab: chrome.tabs.Tab, limit: number): Promise<PageText> => runInTab(tab, pageTextInPage, limit)

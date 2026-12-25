/**
 * The page script is in the manifest for every site, so Chrome adds it to each page that loads. This reaches the pages that
 * were open before Party was installed or updated, and tells every page when the setup changes.
 */
import { getLocal } from '~/shared/storage'
import { SETUP_CHANGED } from '~/shared/messages'

const FILE = 'content/selection.js'

/** Chrome's own content scripts reach only pages that load later. Pages that are asleep, or that Chrome protects, are left alone. */
export async function reachOpenPages() {
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })
  await Promise.all(tabs.map(({ id }) => chrome.scripting.executeScript({ target: { tabId: id!, allFrames: true }, files: [FILE] }).catch(() => undefined)))
}

const tellPage = (tabId: number) => chrome.tabs.sendMessage(tabId, SETUP_CHANGED).catch(() => undefined)

export async function tellPages() {
  await Promise.all((await chrome.tabs.query({})).map(({ id }) => tellPage(id!)))
}

/** Websites only, and not where the user switched the answers off or hid them. */
export async function isOnFor(url: string | undefined): Promise<boolean> {
  if (!url || !/^https?:/.test(url)) return false
  const { pagesOn, hiddenSites } = await getLocal()
  return pagesOn && !hiddenSites.includes(`${new URL(url).origin}/*`)
}

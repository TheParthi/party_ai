/** Keeps the bar on selected text registered for exactly the sites the user has allowed, also in pages that are open already. */
import { allowedSites } from '~/shared/sites'
import { getLocal } from '~/shared/storage'
import { SETUP_CHANGED } from '~/shared/messages'

const ID = 'selection-button'
const FILE = 'content/selection.js'

export async function syncSelectionButton() {
  const { hiddenSites } = await getLocal()
  const matches = await allowedSites()
  const [existing] = await chrome.scripting.getRegisteredContentScripts({ ids: [ID] })
  if (matches.length === 0) {
    if (existing) await chrome.scripting.unregisterContentScripts({ ids: [ID] })
  } else {
    const script = {
      id: ID,
      js: [FILE],
      matches,
      excludeMatches: hiddenSites,
      // Before the scripts of the page, or they would hear our keys first.
      runAt: 'document_start' as const,
      // Whoever works in a frame presses keys there. Editors often write in one without an address.
      allFrames: true,
      matchOriginAsFallback: true,
    }
    if (existing) await chrome.scripting.updateContentScripts([script])
    else await chrome.scripting.registerContentScripts([script])
  }
  await updateOpenPages(matches)
}

/** Registering reaches only pages that are loaded later. */
async function updateOpenPages(matches: string[]) {
  const tabs = await chrome.tabs.query({})
  const allowed = matches.length ? new Set((await chrome.tabs.query({ url: matches })).map(({ id }) => id)) : new Set()
  await Promise.all(
    tabs.map(async ({ id }) => {
      // Pages that are asleep, or that Chrome protects, are left alone.
      if (allowed.has(id)) await chrome.scripting.executeScript({ target: { tabId: id!, allFrames: true }, files: [FILE] }).catch(() => undefined)
      await tellPage(id!)
    }),
  )
}
const tellPage = (tabId: number) => chrome.tabs.sendMessage(tabId, SETUP_CHANGED).catch(() => undefined)

export async function tellPages() {
  await Promise.all((await chrome.tabs.query({})).map(({ id }) => tellPage(id!)))
}

export async function isOnFor(url: string | undefined): Promise<boolean> {
  if (!url || !/^https?:/.test(url)) return false
  const origin = `${new URL(url).origin}/*`
  const { hiddenSites } = await getLocal()
  return !hiddenSites.includes(origin) && (await allowedSites()).length > 0 && (await chrome.permissions.contains({ origins: [origin] }))
}

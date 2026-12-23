/**
 * The side panel belongs to one tab: it opens for the tab where it was asked for, and is not there in any other.
 * Chrome does that for a panel whose options name a tab, as long as the manifest names no panel for all of them.
 */

/** Must run before anything is awaited: Chrome opens the panel only while it handles the user's action. */
export function openPanel(tabId: number): Promise<void> {
  void chrome.sidePanel.setOptions({ tabId, path: `panel.html?tab=${tabId}`, enabled: true })
  return chrome.sidePanel.open({ tabId })
}

/** The tab this panel belongs to. Null in the popup and in the service worker. */
export function ownTab(): number | null {
  const id = new URLSearchParams(location.search).get('tab')
  return id ? Number(id) : null
}

export async function isPanelOpen(tabId: number): Promise<boolean> {
  const found = await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL' as chrome.runtime.ContextType] })
  return found.some(({ documentUrl }) => documentUrl?.endsWith(`panel.html?tab=${tabId}`))
}

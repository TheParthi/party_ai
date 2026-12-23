/** Keeps the button on selected text registered for exactly the sites the user has allowed. */
import { allowedSites } from '~/shared/sites'
import { getLocal } from '~/shared/storage'

const ID = 'selection-button'

export async function syncSelectionButton() {
  const { hiddenSites } = await getLocal()
  const matches = await allowedSites()
  const [existing] = await chrome.scripting.getRegisteredContentScripts({ ids: [ID] })
  if (matches.length === 0) {
    if (existing) await chrome.scripting.unregisterContentScripts({ ids: [ID] })
    return
  }
  const script = { id: ID, js: ['content/selection.js'], matches, excludeMatches: hiddenSites, runAt: 'document_idle' as const }
  if (existing) await chrome.scripting.updateContentScripts([script])
  else await chrome.scripting.registerContentScripts([script])
}

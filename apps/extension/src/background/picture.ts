/**
 * The captured picture whose answer is shown on the page. It waits in session storage, which is in memory, so that asking
 * again needs no new capture. The page never gets it. It goes when it was answered, or with its tab.
 */
import type { CapturedImage } from '@/shared/intents'

const key = (tabId: number) => `picture:${tabId}`

export const keepPicture = (tabId: number, image: CapturedImage) => chrome.storage.session.set({ [key(tabId)]: image })
export const forgetPicture = (tabId: number) => chrome.storage.session.remove(key(tabId))
export async function findPicture(tabId: number) {
  return (await chrome.storage.session.get(key(tabId)))[key(tabId)] as CapturedImage | undefined
}

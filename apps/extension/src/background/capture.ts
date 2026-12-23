/** Capturing a chosen part of the visible page. Nothing is captured before the user has drawn an area, and confirmed it when it goes to the panel. */
import { toDataUrl } from '@/shared/data-url'
import { cropArea, type Rect, type Viewport } from '@/shared/geometry'
import type { CapturedImage } from '@/shared/intents'
import { prepareImage } from '@/panel/images'
import { sendIntent } from '~/shared/intents'
import { CANCEL_REGION } from '~/shared/messages'
import { accessProblem } from '~/shared/tabs'
import { keepPicture } from './picture'

const running = (tabId: number) => `capture:${tabId}`
/** Session storage holds 10 MB for everything. */
const MAX_DATA_URL = 7_000_000
/** Below the server's usual limit of 5 MB. */
const MAX_MEGABYTES = 4

/** In the panel the user sees the picture and asks about it. On the page the drawn area is answered at once. */
type Place = 'panel' | 'page'

async function choose(tab: chrome.tabs.Tab, place: Place) {
  const target = { tabId: tab.id! }
  await chrome.scripting.executeScript({
    target,
    func: (inPage: boolean) => void ((globalThis as { quickassistAnswerInPage?: boolean }).quickassistAnswerInPage = inPage),
    args: [place === 'page'],
  })
  await chrome.scripting.executeScript({ target, files: ['content/region.js'] })
  await chrome.storage.session.set({ [running(tab.id!)]: place })
}

export async function startCapture(tab: chrome.tabs.Tab) {
  await sendIntent(tab.id!, { kind: 'capturing', capture: tab.id! })
  await choose(tab, 'panel').catch(() => sendIntent(tab.id!, { kind: 'problem', message: accessProblem(tab.url).message }))
}

/** Fails where Chrome lets no script in. */
export const startCaptureInPage = (tab: chrome.tabs.Tab) => choose(tab, 'page')

/** Runs in the page, after content/answer.js. */
const answerPicture = (rect: Rect, problem: string) =>
  (globalThis as { quickassistAnswerPicture?: (rect: Rect, problem: string) => void }).quickassistAnswerPicture?.(rect, problem)

async function showInPage(tab: chrome.tabs.Tab, rect: Rect, problem = '') {
  const target = { tabId: tab.id! }
  await chrome.scripting.executeScript({ target, files: ['content/answer.js'] })
  await chrome.scripting.executeScript({ target, func: answerPicture, args: [rect, problem] })
}

export async function cancelCapture(tabId: number) {
  await chrome.storage.session.remove(running(tabId))
  // The page may be gone already, and that is as good as cancelled.
  await chrome.tabs.sendMessage(tabId, CANCEL_REGION).catch(() => undefined)
}

export async function finishCapture(tab: chrome.tabs.Tab, rect: Rect, viewport: Viewport) {
  const name = running(tab.id!)
  // Only an area selection that this extension started may lead to a screenshot.
  const place = (await chrome.storage.session.get(name))[name] as Place | undefined
  if (!place) return
  await chrome.storage.session.remove(name)
  const refuse = (message: string) => (place === 'page' ? showInPage(tab, rect, message) : sendIntent(tab.id!, { kind: 'problem', message }))
  const [current] = await chrome.tabs.query({ active: true, windowId: tab.windowId })
  if (current?.id !== tab.id) return refuse('You changed to another tab, so nothing was captured.')
  try {
    const image = await crop(await photograph(tab.windowId), rect, viewport)
    if (place === 'panel') return await sendIntent(tab.id!, { kind: 'image', image })
    const file = await (await fetch(image.dataUrl)).blob()
    await keepPicture(tab.id!, await prepareImage(file, image.name, MAX_MEGABYTES))
  } catch {
    return refuse(accessProblem(tab.url).message)
  }
  await showInPage(tab, rect)
}

/** Chrome allows two of these in a second. Someone who is quicker waits a moment. */
async function photograph(windowId: number) {
  const take = () => chrome.tabs.captureVisibleTab(windowId, { format: 'png' })
  try {
    return await take()
  } catch (error) {
    if (!String(error).includes('MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND')) throw error
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    return take()
  }
}

export async function crop(screenshot: string, rect: Rect, viewport: Viewport): Promise<CapturedImage> {
  const whole = await createImageBitmap(await (await fetch(screenshot)).blob())
  const area = cropArea(rect, viewport, whole)
  const canvas = new OffscreenCanvas(area.width, area.height)
  canvas.getContext('2d')!.drawImage(whole, area.x, area.y, area.width, area.height, 0, 0, area.width, area.height)
  whole.close()
  let dataUrl = await toDataUrl(await canvas.convertToBlob({ type: 'image/png' }))
  if (dataUrl.length > MAX_DATA_URL) dataUrl = await toDataUrl(await canvas.convertToBlob({ type: 'image/webp', quality: 0.92 }))
  return { dataUrl, width: area.width, height: area.height, name: 'Part of the page' }
}

/** Capturing a chosen part of the visible page. Nothing is captured before the user confirms an area. */
import { toDataUrl } from '@/shared/data-url'
import { cropArea, type Rect, type Viewport } from '@/shared/geometry'
import type { CapturedImage } from '@/shared/intents'
import { sendIntent } from '~/shared/intents'
import { CANCEL_REGION } from '~/shared/messages'
import { accessProblem } from '~/shared/tabs'

const running = (tabId: number) => `capture:${tabId}`
/** Session storage holds 10 MB for everything. */
const MAX_DATA_URL = 7_000_000

export async function startCapture(tab: chrome.tabs.Tab) {
  await sendIntent(tab.windowId, { kind: 'capturing', capture: tab.id! })
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id! }, files: ['content/region.js'] })
    await chrome.storage.session.set({ [running(tab.id!)]: true })
  } catch {
    await sendIntent(tab.windowId, { kind: 'problem', message: accessProblem(tab.url).message })
  }
}

export async function cancelCapture(tabId: number) {
  await chrome.storage.session.remove(running(tabId))
  // The page may be gone already, and that is as good as cancelled.
  await chrome.tabs.sendMessage(tabId, CANCEL_REGION).catch(() => undefined)
}

export async function finishCapture(tab: chrome.tabs.Tab, rect: Rect, viewport: Viewport) {
  const name = running(tab.id!)
  // Only an area selection that this extension started may lead to a screenshot.
  if (!(await chrome.storage.session.get(name))[name]) return
  await chrome.storage.session.remove(name)
  const [current] = await chrome.tabs.query({ active: true, windowId: tab.windowId })
  if (current?.id !== tab.id) {
    await sendIntent(tab.windowId, { kind: 'problem', message: 'You changed to another tab, so nothing was captured.' })
    return
  }
  try {
    const screenshot = await photograph(tab.windowId)
    await sendIntent(tab.windowId, { kind: 'image', image: await crop(screenshot, rect, viewport) })
  } catch {
    await sendIntent(tab.windowId, { kind: 'problem', message: accessProblem(tab.url).message })
  }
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

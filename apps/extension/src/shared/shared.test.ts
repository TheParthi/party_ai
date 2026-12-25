import { chromeMock, EXTENSION_ID, TAB } from '~/test/chrome'
import { cropArea } from '@/shared/geometry'
import { receiveIntents, sendIntent } from './intents'
import { readMessage } from './messages'
import { NO_TEXT_IN_PDF } from './page'
import { accessProblem, NOT_ALLOWED, PROTECTED_PAGE, readSelection } from './tabs'

const visual = { offsetLeft: 0, offsetTop: 0, scale: 1, width: 1000, height: 500 }
const viewport = { width: 1000, height: 500, ratio: 1, visual }

describe('the area of a screenshot', () => {
  const rect = { x: 100, y: 40, width: 200, height: 100 }
  it.each([1, 1.25, 1.5, 2])('follows a display scale of %s', (scale) => {
    const image = { width: 1000 * scale, height: 500 * scale }
    expect(cropArea(rect, { ...viewport, ratio: scale }, image)).toEqual({ x: 100 * scale, y: 40 * scale, width: 200 * scale, height: 100 * scale })
  })
  it('is exact although Chrome rounds the size of a zoomed page', () => {
    const zoomed = { ...viewport, width: 613, height: 400, ratio: 3 }
    expect(cropArea({ x: 120, y: 0, width: 200, height: 10 }, zoomed, { width: 1840, height: 1200 })).toEqual({ x: 360, y: 0, width: 600, height: 30 })
  })

  it('follows pinch zoom', () => {
    const zoomed = { ...viewport, visual: { offsetLeft: 100, offsetTop: 40, scale: 2, width: 500, height: 250 } }
    expect(cropArea(rect, zoomed, { width: 1000, height: 500 })).toEqual({ x: 0, y: 0, width: 400, height: 200 })
  })
  it('never leaves the screenshot', () => {
    expect(cropArea({ x: 900, y: 450, width: 500, height: 500 }, viewport, { width: 1000, height: 500 })).toEqual({ x: 900, y: 450, width: 100, height: 50 })
  })
})

describe('messages', () => {
  const page = { id: EXTENSION_ID, tab: TAB, frameId: 0, url: TAB.url } as chrome.runtime.MessageSender
  const own = { id: EXTENSION_ID, url: `chrome-extension://${EXTENSION_ID}/panel.html` } as chrome.runtime.MessageSender
  const selection = { type: 'selection', action: 'ASK', selection: { text: 'Hello', title: '', url: TAB.url } }

  it('accepts what each sender may send', () => {
    expect(readMessage(selection, page)).toEqual(selection)
    expect(readMessage({ type: 'start-capture', tabId: 7 }, own)).toEqual({ type: 'start-capture', tabId: 7 })
    expect(readMessage({ type: 'region-selected', rect: { x: 0, y: 0, width: 9, height: 9 }, viewport }, page)).not.toBeNull()
  })
  it('lets a frame ask for the keys, run a command and give its text, and nothing else', () => {
    const frame = { ...page, frameId: 3 }
    const text = { ...selection, type: 'frame-selection', place: { left: 1, right: 2, top: 3, bottom: 4 } }
    for (const allowed of [{ type: 'page-setup' }, { type: 'command', command: 'toggle-panel' }, text, { ...text, place: null }]) {
      expect(readMessage(allowed, frame)).toEqual(allowed)
    }
    for (const refused of [{ type: 'load-answer' }, { type: 'region-cancelled' }, { ...text, place: { left: '1' } }, { ...text, place: undefined }, { ...text, action: 'DELETE' }]) {
      expect(readMessage(refused, frame)).toBeNull()
    }
    expect(readMessage(text, page)).toBeNull()
  })
  it.each([
    ['another extension', selection, { ...page, id: 'someone-else' }],
    ['a frame inside the page', selection, { ...page, frameId: 3 }],
    ['a page that wants to start a capture', { type: 'start-capture', tabId: 7 }, page],
    ['an unknown action', { ...selection, action: 'DELETE' }, page],
    ['an empty selection', { ...selection, selection: { ...selection.selection, text: '' } }, page],
    ['an enormous selection', { ...selection, selection: { ...selection.selection, text: 'x'.repeat(50_001) } }, page],
    ['an area without numbers', { type: 'region-selected', rect: { x: '0' }, viewport }, page],
    ['something else', 'selection', page],
  ])('refuses %s', (_, value, sender) => {
    expect(readMessage(value, sender)).toBeNull()
  })
})

it('hides an open panel, but not the one Chrome has just opened for that key', async () => {
  const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
  const now = vi.spyOn(performance, 'now').mockReturnValue(1_000)
  const handle = vi.fn()
  const stop = receiveIntents(1, handle)
  await sendIntent(1, { kind: 'toggle' })
  await new Promise((resolve) => setTimeout(resolve))
  expect(close).not.toHaveBeenCalled()
  now.mockReturnValue(60_000)
  await sendIntent(1, { kind: 'toggle' })
  await vi.waitFor(() => expect(close).toHaveBeenCalledOnce())
  expect(handle).not.toHaveBeenCalled()
  stop()
  vi.restoreAllMocks()
})

it('hands each intent to the panel of its window once', async () => {
  const first = vi.fn()
  const second = vi.fn()
  await sendIntent(1, { kind: 'open', mode: 'code' })
  const stop = receiveIntents(1, first)
  receiveIntents(2, second)
  await vi.waitFor(() => expect(first).toHaveBeenCalledTimes(1))
  await sendIntent(1, { kind: 'open', mode: 'ask' })
  await vi.waitFor(() => expect(first).toHaveBeenCalledTimes(2))
  stop()
  await sendIntent(1, { kind: 'open', mode: 'ask' })
  await Promise.resolve()
  expect(first).toHaveBeenCalledTimes(2)
  expect(second).not.toHaveBeenCalled()
  expect(chromeMock()).toBeDefined()
})

it('explains why a page cannot be read', () => {
  expect(accessProblem('chrome://settings').message).toBe(PROTECTED_PAGE)
  expect(accessProblem(undefined).message).toBe(NOT_ALLOWED)
})

it('says what to do in a PDF, whose selected text Chrome keeps to itself', async () => {
  const nothing = { text: '', title: 'A paper', url: TAB.url, surrounding: '' }
  const { executeScript } = chromeMock().scripting
  executeScript.mockResolvedValueOnce([{ result: nothing }]).mockResolvedValueOnce([{ result: 'application/pdf' }])
  await expect(readSelection(TAB)).rejects.toThrow(NO_TEXT_IN_PDF)
  executeScript.mockResolvedValueOnce([{ result: nothing }]).mockResolvedValueOnce([{ result: 'text/html' }])
  await expect(readSelection(TAB)).resolves.toMatchObject({ text: '' })
})

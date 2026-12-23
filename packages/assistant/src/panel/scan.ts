/** Turns a picture of code or of a problem into text that the user can correct before it is used. */
import { ApiError } from '@/api/client'
import { streamAnswer } from '@/api/stream'
import { withoutFence } from '@/shared/code-actions'
import type { CapturedImage } from '@/shared/intents'
import { getWorkspace, update } from './workspace'

export type Scan = {
  image: CapturedImage
  /** `review`: the user checks the text. */
  status: 'waiting' | 'reading' | 'review'
  text: string
  problem: string | null
}
export type ScanKind = 'EXTRACT_TEXT' | 'DIAGRAM'

let running: AbortController | null = null

export function dropScan() {
  running?.abort()
  running = null
  update({ scan: null, focusQuestion: true })
}

/** Sends the picture. Nothing of it stays in a conversation. */
export async function readPicture(kind: ScanKind) {
  const { scan } = getWorkspace()
  if (!scan) return
  const mine = (running = new AbortController())
  const show = (change: Partial<Scan>) => {
    const { scan: current } = getWorkspace()
    if (running === mine && current) update({ scan: { ...current, ...change } })
  }
  show({ status: 'reading', text: '', problem: null })
  const { dataUrl, name } = scan.image
  const body = { action: kind, images: [{ data: dataUrl, name }], save: false, stream: true }
  let text = ''
  try {
    await streamAnswer('/answer/image', body, { signal: mine.signal, onStart: () => undefined, onText: (piece) => (text += piece) })
    text = withoutFence(text)
    show(text ? { status: 'review', text } : { status: 'waiting', problem: 'No text was found in the picture.' })
  } catch (error) {
    show({ status: 'waiting', problem: error instanceof ApiError ? error.message : null })
  }
}

export const stopReading = () => running?.abort()

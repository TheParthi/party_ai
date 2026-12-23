/** Pictures that wait to be sent. A picture is checked and, when it is too large, made smaller before it is shown. */
import { toDataUrl } from '@/shared/data-url'
import type { CapturedImage } from '@/shared/intents'

export type Picture = CapturedImage & {
  id: string
  /** Taken from a page, so it can be taken again. */
  isCaptured: boolean
  /** It was part of a question already, and stays for the next one. */
  isSent: boolean
}

export const ACCEPTED = 'image/png,image/jpeg,image/webp'
/** The server makes larger pictures smaller as well, so more pixels would only make the upload longer. */
const MAX_SIDE = 2_560

export class ImageError extends Error {}

/** The type is read from the first bytes. A file name or a stated type can be wrong. */
export function typeOf(start: Uint8Array): string | null {
  const text = String.fromCharCode(...start.subarray(0, 12))
  if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (text.startsWith('RIFF') && text.slice(8) === 'WEBP') return 'image/webp'
  return null
}

export async function prepareImage(file: Blob, name: string, maxMegabytes: number): Promise<CapturedImage> {
  const type = typeOf(new Uint8Array(await file.slice(0, 12).arrayBuffer()))
  if (!type) throw new ImageError(`“${name}” is not a PNG, JPEG or WebP picture.`)
  const whole = await createImageBitmap(file).catch(() => {
    throw new ImageError(`“${name}” is damaged and could not be opened.`)
  })
  try {
    if (Math.min(whole.width, whole.height) < 8) throw new ImageError(`“${name}” is too small to show anything.`)
    const limit = maxMegabytes * 1_000_000
    if (file.size <= limit) {
      return { dataUrl: await toDataUrl(new Blob([file], { type })), width: whole.width, height: whole.height, name }
    }
    const scale = Math.min(1, MAX_SIDE / Math.max(whole.width, whole.height))
    const canvas = new OffscreenCanvas(Math.round(whole.width * scale), Math.round(whole.height * scale))
    const context = canvas.getContext('2d')!
    context.imageSmoothingQuality = 'high'
    context.drawImage(whole, 0, 0, canvas.width, canvas.height)
    // PNG keeps the edges of small text exactly. A photograph does not fit that way, and does not need it.
    const attempts = type === 'image/jpeg' ? [] : [{ type: 'image/png' }]
    for (const options of [...attempts, { type: 'image/webp', quality: 0.92 }, { type: 'image/webp', quality: 0.8 }]) {
      const smaller = await canvas.convertToBlob(options)
      if (smaller.size <= limit) return { dataUrl: await toDataUrl(smaller), width: canvas.width, height: canvas.height, name }
    }
    throw new ImageError(`“${name}” is too large, even after making it smaller. The limit is ${maxMegabytes} MB.`)
  } finally {
    whole.close()
  }
}

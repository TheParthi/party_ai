/** Fetches a package with the token of the session, shows how far it is, checks it, and only then saves it. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { readJson } from '@quickassist/ui/lib/http'
import { authorizedFetch } from '@/lib/api'
import { reasonOf } from '@/lib/reason'
import type { Download } from '../site/api'

export type DownloadState =
  | { status: 'idle' }
  | { status: 'running'; received: number }
  | { status: 'done'; checked: boolean }
  | { status: 'failed'; message: string }

export class ChecksumError extends Error {}

export function useDownload(file: Pick<Download, 'platform' | 'file_name' | 'size' | 'sha256'>) {
  const [state, setState] = useState<DownloadState>({ status: 'idle' })
  const running = useRef<AbortController | null>(null)
  useEffect(() => () => running.current?.abort(), [])

  const start = useCallback(async () => {
    const controller = new AbortController()
    running.current = controller
    setState({ status: 'running', received: 0 })
    try {
      const response = await authorizedFetch(`/downloads/${file.platform}`, { signal: controller.signal })
      if (!response.ok) await readJson(response)
      const parts = await read(response, (received) => setState({ status: 'running', received }))
      const blob = new Blob(parts, { type: 'application/octet-stream' })
      const checked = await matches(blob, file.sha256)
      if (controller.signal.aborted) return
      save(blob, file.file_name)
      setState({ status: 'done', checked })
    } catch (error) {
      if (controller.signal.aborted) return setState({ status: 'idle' })
      const message =
        error instanceof ChecksumError ? error.message : error instanceof TypeError ? BROKEN : reasonOf(error)
      setState({ status: 'failed', message })
    }
  }, [file.platform, file.file_name, file.sha256])

  const cancel = useCallback(() => running.current?.abort(), [])
  return { state, start, cancel }
}

/** What fetch throws when the connection ends in the middle of a file. */
const BROKEN = 'The connection broke before the file was complete. Nothing was saved. Try again.'

async function read(response: Response, onProgress: (received: number) => void) {
  const parts: BlobPart[] = []
  const reader = response.body!.getReader()
  let received = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return parts
    parts.push(value as Uint8Array<ArrayBuffer>)
    received += value.length
    onProgress(received)
  }
}

/** False when this browser cannot work out checksums, which it only does on https. */
async function matches(blob: Blob, sha256: string) {
  if (!globalThis.crypto?.subtle) return false
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))
  const found = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
  if (found === sha256.toLowerCase()) return true
  throw new ChecksumError('The file arrived damaged and was not saved. Try again.')
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = Object.assign(document.createElement('a'), { href: url, download: name })
  link.click()
  // The browser needs the address until it has started to save.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

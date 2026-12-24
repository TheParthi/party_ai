import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import type { Download } from '../site/api'

/** For people who want to compare the file on their own. */
export function Checksum({ file }: { file: Pick<Download, 'file_name' | 'sha256'> }) {
  const [copied, setCopied] = useState<'no' | 'yes' | 'refused'>('no')
  const copy = () =>
    void navigator.clipboard?.writeText(file.sha256).then(
      () => setCopied('yes'),
      () => setCopied('refused'),
    )
  return (
    <div className="max-w-md space-y-1.5 text-sm">
      <p className="flex items-center justify-between gap-4">
        <span className="font-semibold">SHA-256 checksum</span>
        <button
          type="button"
          onClick={copy}
          aria-label={`Copy the checksum of ${file.file_name}`}
          className="link flex min-h-11 items-center gap-1.5"
        >
          {copied === 'yes' ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
          {copied === 'yes' ? 'Copied' : 'Copy'}
        </button>
      </p>
      <p className="rounded-control bg-under px-3.5 py-2.5 font-mono text-[0.8125rem] leading-relaxed wrap-anywhere">
        {file.sha256}
      </p>
      <p role="status" className="text-muted">
        {copied === 'refused' && 'Your browser did not allow copying. Select the text and press Ctrl+C.'}
      </p>
    </div>
  )
}

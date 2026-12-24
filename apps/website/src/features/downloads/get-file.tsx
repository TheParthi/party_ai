/** One package: the button, how far it is, and whether it arrived whole. */
import { CircleAlert, CircleCheck, Download as DownloadIcon, RotateCw } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@quickassist/ui/button'
import { deviceOf } from '@/lib/device'
import { entrance } from '@/lib/return-path'
import { useSession } from '@/lib/session'
import type { Download } from '../site/api'
import { formatSize } from './format'
import { useDownload } from './use-download'

type GetFileProps = {
  file: Download
  label: string
  /** The one that suits this visitor best. */
  main?: boolean
  /** Shown when the file is there. */
  after?: React.ReactNode
}

export function GetFile({ file, label, main, after }: GetFileProps) {
  const signedIn = useSession().status === 'signed-in'
  const { state, start, cancel } = useDownload(file)
  const variant = main ? 'primary' : 'secondary'
  const size = 'h-13 px-6 text-base max-sm:w-full'

  if (!signedIn) {
    return (
      <Button asChild variant={variant} className={size}>
        <Link to={entrance('/signup', `/download?get=${file.platform}`)}>Sign up to download</Link>
      </Button>
    )
  }
  if (state.status === 'running') {
    const percent = Math.min(100, Math.floor((state.received / file.size) * 100))
    return (
      <div className="max-w-md space-y-2">
        <div
          role="progressbar"
          aria-label={`Downloading ${file.file_name}`}
          aria-valuenow={percent}
          aria-valuetext={`${percent} percent`}
          className="relative h-13 overflow-hidden rounded-control bg-under"
        >
          <div className="absolute inset-y-0 left-0 bg-selection" style={{ width: `${percent}%` }} />
          <p className="relative flex h-full items-center justify-between px-4 tabular-nums">
            <span>{percent < 100 ? 'Downloading' : 'Checking the file'}</span>
            <span>
              {formatSize(state.received)} of {formatSize(file.size)}
            </span>
          </p>
        </div>
        <button type="button" onClick={cancel} className="link min-h-11">
          Cancel
        </button>
      </div>
    )
  }
  return (
    <div className="space-y-3">
      <Button variant={state.status === 'done' ? 'secondary' : variant} className={size} onClick={() => void start()}>
        {state.status === 'idle' ? <DownloadIcon aria-hidden /> : <RotateCw aria-hidden />}
        {{ idle: label, done: 'Download again', failed: 'Try again' }[state.status]}
      </Button>
      <div role="status">
        {state.status === 'done' && (
          <div className="flex max-w-md items-start gap-2">
            <CircleCheck aria-hidden className="mt-1 size-5 shrink-0 text-success" />
            <div>
              <p>
                {file.file_name} is in your Downloads folder.
                {state.checked && ' It was checked and is complete.'}
              </p>
              {after}
            </div>
          </div>
        )}
      </div>
      {state.status === 'failed' && (
        <p role="alert" className="flex max-w-md items-start gap-2">
          <CircleAlert aria-hidden className="mt-1 size-5 shrink-0 text-danger" />
          {state.message}
        </p>
      )}
      {deviceOf() === 'phone' && (
        <p className="max-w-md text-sm text-muted">This file is for a computer. A phone cannot open it.</p>
      )}
    </div>
  )
}

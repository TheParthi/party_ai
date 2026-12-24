import type { ReactNode } from 'react'
import { ExternalLink, MonitorDown } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { Button } from '@quickassist/ui/button'
import { LoadingNote, Skeleton } from '@quickassist/ui/skeleton'
import { Problem } from '@/components/problem'
import { Selected } from '@/components/selected'
import { deviceOf } from '@/lib/device'
import { useSession } from '@/lib/session'
import { usePage } from '@/lib/use-page'
import { useSite, type Download, type PublicSite } from '../site/api'
import { Checksum } from './checksum'
import { formatSize } from './format'
import { GetFile } from './get-file'
import { BROWSERS, offerOf } from './packages'
import { Steps, StoreSteps } from './steps'

export function Component() {
  usePage(
    'Download',
    'Party for Windows 10 and 11, and the browser extension for Chrome and Edge. With installation steps and checksums.',
  )
  const signedOut = useSession().status === 'signed-out'
  const { data, error, refetch, isFetching } = useSite()
  const device = deviceOf()
  return (
    <div className="page pt-8 pb-28 md:pt-14">
      <h1 className="type-question">
        <Selected>Where do you want it?</Selected>
      </h1>
      {device === 'phone' ? (
        <p className="mt-8 flex max-w-xl items-start gap-3 text-lg">
          <MonitorDown aria-hidden className="mt-1 size-6 shrink-0 text-signal" />
          <span>
            Party runs on computers. Open <strong className="font-semibold">{window.location.host}/download</strong> on
            yours and sign in there.
          </span>
        </p>
      ) : (
        <p className="mt-8 max-w-xl text-lg md:ml-[8%] md:text-xl">
          {signedOut
            ? 'Everybody can see what there is. To download it, make a free account first.'
            : 'Both are included in your account. Take one, or both.'}
        </p>
      )}
      <div className="mt-14">
        {data ? (
          <Packages site={data} />
        ) : error ? (
          <Problem
            title="The downloads could not be loaded"
            error={error}
            onRetry={() => void refetch()}
            retrying={isFetching}
          />
        ) : (
          <Waiting />
        )}
      </div>
    </div>
  )
}

function Packages({ site }: { site: PublicSite }) {
  const [params, setParams] = useSearchParams()
  const wanted = params.get('get')
  const { windows, extension, other, store } = offerOf(site, wanted)
  const device = deviceOf()
  const main = wanted
    ? wanted === 'WINDOWS'
      ? 'app'
      : 'extension'
    : device === 'windows'
      ? 'app'
      : device === 'other'
        ? 'extension'
        : null
  return (
    <>
      <Package
        name="On Windows"
        about="The app for Windows 10 and 11, 64-bit. It works in front of every program."
        note={device === 'other' && 'This computer does not seem to run Windows. The app works on Windows only.'}
        file={windows}
        action={windows && <GetFile file={windows} label="Download for Windows" main={main === 'app'} />}
      >
        {windows && <Steps file={windows} />}
      </Package>
      <Package
        name={store || !extension ? 'In the browser' : `In ${BROWSERS[extension.platform]}`}
        about="The extension for Chrome and Edge, version 120 or newer."
        note={device === 'other' && 'It should also run in Chrome on a Mac, but that has not been tested.'}
        file={store ? undefined : extension}
        available={Boolean(store ?? extension)}
        action={
          store ? (
            <Button asChild variant={main === 'extension' ? 'primary' : 'secondary'} className="h-13 px-6 text-base">
              <a href={store} target="_blank" rel="noreferrer">
                <ExternalLink aria-hidden />
                Open the store page
              </a>
            </Button>
          ) : (
            extension && (
              <>
                <GetFile
                  key={extension.platform}
                  file={extension}
                  label={`Download for ${BROWSERS[extension.platform]}`}
                  main={main === 'extension'}
                />
                {other && (
                  <button
                    type="button"
                    className="link mt-1 block min-h-11"
                    onClick={() => setParams({ get: other.platform }, { replace: true, preventScrollReset: true })}
                  >
                    I use {BROWSERS[other.platform]}
                  </button>
                )}
              </>
            )
          )
        }
      >
        {store ? <StoreSteps /> : extension && <Steps file={extension} />}
      </Package>
    </>
  )
}

type PackageProps = {
  name: string
  about: string
  note?: ReactNode
  file?: Download
  available?: boolean
  action?: ReactNode
  children?: ReactNode
}

function Package({ name, about, note, file, available = Boolean(file), action, children }: PackageProps) {
  return (
    <section
      aria-label={name}
      className="grid gap-x-20 gap-y-10 border-t py-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
    >
      <div className="space-y-5">
        <div>
          <h2 className="type-figure">{name}</h2>
          <p className="mt-3 max-w-md text-lg">{about}</p>
          {note && <p className="mt-2 max-w-md text-muted">{note}</p>}
        </div>
        {file && (
          <p className="text-muted">
            Version {file.version}, {formatSize(file.size)}
          </p>
        )}
        {available ? action : <p className="font-medium">It is not available yet. Please look again later.</p>}
        {file && <Checksum key={file.sha256 + file.platform} file={file} />}
      </div>
      {available && (
        <div>
          <h3 className="mb-5 text-xl font-semibold">How to install it</h3>
          {children}
        </div>
      )}
    </section>
  )
}

function Waiting() {
  return (
    <>
      <LoadingNote>Loading the downloads</LoadingNote>
      {[0, 1].map((row) => (
        <div key={row} aria-hidden className="grid gap-x-20 gap-y-10 border-t py-12 lg:grid-cols-[5fr_7fr]">
          <div className="space-y-5">
            <Skeleton className="h-14 w-64" />
            <Skeleton className="h-6 w-80" />
            <Skeleton className="h-13 w-52" />
            <Skeleton className="h-20 max-w-md" />
          </div>
          <Skeleton className="h-64" />
        </div>
      ))}
    </>
  )
}

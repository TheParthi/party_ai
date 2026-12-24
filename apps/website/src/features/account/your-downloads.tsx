import { ExternalLink } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@quickassist/ui/button'
import { Skeleton } from '@quickassist/ui/skeleton'
import { formatSize } from '../downloads/format'
import { GetFile } from '../downloads/get-file'
import { BROWSERS, offerOf } from '../downloads/packages'
import { useSite, type Download } from '../site/api'

/** Both products, ready to take. The steps are on the page with the downloads. */
export function YourDownloads() {
  const { data, error } = useSite()
  const offer = data && offerOf(data, null)
  return (
    <section aria-label="Downloads" className="border-t py-10 md:py-12">
      <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-1">
        <h2 className="type-figure">Downloads</h2>
        <Link to="/download" className="link touch-link">
          Installation steps and checksums
        </Link>
      </div>
      {error && !data ? (
        <p className="mt-8">The downloads could not be loaded. The page with the installation steps tries again.</p>
      ) : (
        <div className="mt-8 grid gap-x-16 gap-y-10 md:grid-cols-2">
          {offer ? (
            <>
              <Package name="Windows app" file={offer.windows} label="Download for Windows" />
              {offer.store ? (
                <div className="space-y-4">
                  <h3 className="text-xl font-semibold">Browser extension</h3>
                  <Button asChild className="h-13 px-6 text-base">
                    <a href={offer.store} target="_blank" rel="noreferrer">
                      <ExternalLink aria-hidden />
                      Open the store page
                    </a>
                  </Button>
                </div>
              ) : (
                <Package
                  name="Browser extension"
                  file={offer.extension}
                  label={offer.extension ? `Download for ${BROWSERS[offer.extension.platform]}` : ''}
                />
              )}
            </>
          ) : (
            [0, 1].map((one) => <Skeleton key={one} className="h-32" />)
          )}
        </div>
      )}
    </section>
  )
}

function Package({ name, file, label }: { name: string; file?: Download; label: string }) {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-xl font-semibold">{name}</h3>
        <p className="text-muted">{file ? `Version ${file.version}, ${formatSize(file.size)}` : 'Not available yet'}</p>
      </div>
      {file && (
        <GetFile
          file={file}
          label={label}
          after={
            <Link to={`/download?get=${file.platform}`} className="link touch-link">
              See how to install it
            </Link>
          }
        />
      )}
    </div>
  )
}

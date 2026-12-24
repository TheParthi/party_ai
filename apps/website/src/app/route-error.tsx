import { RotateCw } from 'lucide-react'
import { Link, useRouteError } from 'react-router'
import { Button } from '@quickassist/ui/button'
import { Selected } from '@/components/selected'
import { usePage } from '@/lib/use-page'

/** Shown when a page crashes, or its code cannot be downloaded after a new version was released. */
export function RouteError() {
  const error = useRouteError()
  const outdated = error instanceof TypeError && /import|module/i.test(error.message)
  usePage('Something went wrong', 'This page could not be shown.', { unlisted: true })
  return (
    <Standing title={outdated ? 'Why did this page not load?' : 'Why did this page stop?'}>
      <p>
        {outdated
          ? 'The connection failed, or the site has been updated since you opened it. Loading it again gets the newest version.'
          : 'A mistake in the page stopped it. Nothing in your account has changed. Loading it again usually helps.'}
      </p>
      <Button variant="primary" className="h-12 px-6" onClick={() => window.location.reload()}>
        <RotateCw aria-hidden />
        Load again
      </Button>
    </Standing>
  )
}

export function NotFoundPage() {
  usePage('Page not found', 'There is no page at this address.', { unlisted: true })
  return (
    <Standing title="Where did this page go?">
      <p>There is no page at this address. The link may be old, or the address may have a typing mistake.</p>
      <Button asChild variant="primary" className="h-12 px-6">
        <Link to="/">Go to the first page</Link>
      </Button>
    </Standing>
  )
}

function Standing({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="page pt-14 pb-32 md:pt-20">
      <h1 className="type-question max-w-[14ch]">
        <Selected>{title}</Selected>
      </h1>
      <div className="mt-8 max-w-lg space-y-7 text-lg md:ml-[8%]">{children}</div>
    </section>
  )
}

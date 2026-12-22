import { Link, useRouteError } from 'react-router'
import { Button } from '@/components/ui/button'
import { EmptyState, ErrorState } from '@/components/ui/states'
import { PageHeader } from '@/components/ui/page'

/** Shown when a page crashes, or its code cannot be downloaded after a new version was released. */
export function RouteError() {
  const error = useRouteError()
  const outdated = error instanceof TypeError && /import|module/i.test(error.message)
  return (
    <ErrorState
      title={outdated ? 'This page could not be downloaded' : 'This page stopped working'}
      message={
        outdated
          ? 'The connection failed, or the console has been updated. Trying again loads the newest version.'
          : 'An unexpected error stopped it. Trying again reloads the page.'
      }
      error={error}
      onRetry={() => window.location.reload()}
    />
  )
}

export function NotFoundPage() {
  return (
    <>
      <PageHeader title="Page not found" />
      <EmptyState
        title="There is no page at this address."
        action={
          <Button asChild variant="primary">
            <Link to="/">Go to the overview</Link>
          </Button>
        }
      >
        The link may be old, or the address may have a typing mistake.
      </EmptyState>
    </>
  )
}

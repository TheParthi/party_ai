/** Below the sign-in form: where an account comes from. On the website, or from the administrator when that is closed. */
import { useQuery } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { api } from '@/api/client'
import { getBackendUrl } from '@/api/session'

export function NoAccount({ className }: { className?: string }) {
  // Another server has another website.
  const { data: site, isPending } = useQuery({
    queryKey: ['public-site', getBackendUrl()],
    queryFn: () => api.get<Schema<'PublicSite'>>('/public/site'),
  })
  // A server from before there was a website does not name one.
  const address = site?.signup_enabled && /^https?:\/\//.test(site.website_url ?? '') ? site.website_url : null
  if (isPending) return <p className={className}>&nbsp;</p>
  if (!address) return <p className={className}>No account? Your administrator creates it.</p>
  return (
    <p className={className}>
      No account?{' '}
      <a href={`${address}/signup`} target="_blank" rel="noopener noreferrer" className="font-medium text-ink underline underline-offset-4">
        Make a free one on the website
      </a>
    </p>
  )
}

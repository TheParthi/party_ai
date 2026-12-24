import { useQuery } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { api } from '@/lib/api'

/** Whether Party can send emails. The server signs in to the mail server each time, so it is not asked for often. */
export function useMailStatus() {
  return useQuery({
    queryKey: ['mail', 'status'],
    queryFn: ({ signal }) => api.get<Schema<'MailStatus'>>('/mail/status', { signal }),
    staleTime: 60_000,
  })
}

/** What the website itself is told. */
export function usePublicSite() {
  return useQuery({
    queryKey: ['public-site'],
    queryFn: ({ signal }) => api.get<Schema<'PublicSite'>>('/public/site', { signal }),
  })
}

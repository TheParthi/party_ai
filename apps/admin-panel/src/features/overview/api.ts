import { useQuery } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { api } from '@/lib/api'

export type Overview = Schema<'Overview'>

/** Refreshes every 30 seconds while the browser tab is visible. */
export function useOverview() {
  return useQuery({
    queryKey: ['overview'],
    queryFn: ({ signal }) => api.get<Overview>('/overview', { signal }),
    refetchInterval: 30_000,
  })
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { api } from '@/lib/api'

export type KeyOverview = Schema<'KeyOverview'>
export type KeyTracking = Schema<'KeyTracking'>
export type KeyModel = Schema<'KeyModel'>
export type Quota = Schema<'QuotaOut'>

/** Every key with its use. It changes with each question, so it is read again while the page is open. */
export function useKeyTracking() {
  return useQuery({
    queryKey: ['tracking'],
    queryFn: ({ signal }) => api.get<KeyOverview>('/tracking/keys', { signal }),
    refetchInterval: 30_000,
  })
}

export function useSetCredit(providerId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: Schema<'CreditInput'>) => api.put<KeyOverview>(`/tracking/keys/${providerId}/credit`, input),
    onSuccess: (saved) => {
      client.setQueryData(['tracking'], saved)
      return client.invalidateQueries({ queryKey: ['audit-logs'] })
    },
  })
}

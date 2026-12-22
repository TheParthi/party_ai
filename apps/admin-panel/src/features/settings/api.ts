import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { api } from '@/lib/api'

export type RuntimeSettings = Schema<'RuntimeSettings'>

export function useSettings() {
  return useQuery({
    queryKey: ['settings'],
    queryFn: ({ signal }) => api.get<RuntimeSettings>('/settings', { signal }),
  })
}

export function useSaveSettings() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (changes: Partial<RuntimeSettings>) => api.patch<RuntimeSettings>('/settings', changes),
    onSuccess: (saved) => {
      client.setQueryData(['settings'], saved)
      // The timezone decides which month the overview counts.
      return Promise.all(['overview', 'budgets', 'audit-logs'].map((key) => client.invalidateQueries({ queryKey: [key] })))
    },
  })
}

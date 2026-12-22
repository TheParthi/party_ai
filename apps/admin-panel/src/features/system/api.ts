import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { api } from '@/lib/api'

export function useSystemStatus() {
  return useQuery({
    queryKey: ['system-status'],
    queryFn: ({ signal }) => api.get<Schema<'SystemStatus'>>('/system/status', { signal }),
  })
}

export function useSwitchAi() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (on: boolean) => api.post<Schema<'AiSwitch'>>(`/system/ai/${on ? 'enable' : 'disable'}`),
    onSuccess: () =>
      Promise.all(
        ['system-status', 'overview', 'audit-logs'].map((key) => client.invalidateQueries({ queryKey: [key] })),
      ),
  })
}

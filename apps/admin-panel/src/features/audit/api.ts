import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { api } from '@/lib/api'

export type AuditEntry = Schema<'AuditEntry'>

export type AuditFilters = {
  action: string
  outcome: string
  actor: string
  since: string | undefined
  until: string | undefined
  limit: number
  offset: number
}

export function useAuditLogs(filters: AuditFilters) {
  return useQuery({
    queryKey: ['audit-logs', filters],
    queryFn: ({ signal }) => api.get<Schema<'Page_AuditEntry_'>>('/audit-logs', { query: filters, signal }),
    placeholderData: keepPreviousData,
  })
}

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { api } from '@/lib/api'

export type UsageRecord = Schema<'UsageOut'>
export type UsageSummary = Schema<'UsageSummary'>
export type Budget = Schema<'BudgetLimitOut'>
export type BudgetInput = Schema<'BudgetLimitInput'>

export function useUsageSummary(since: string) {
  return useQuery({
    queryKey: ['usage', 'summary', since],
    queryFn: ({ signal }) => api.get<UsageSummary>('/usage/summary', { query: { since }, signal }),
    placeholderData: keepPreviousData,
    enabled: since !== '',
  })
}

export type UsageFilters = {
  since: string
  status: string
  provider_id: string
  model_id: string
  user_id: string
  task_type: string
  category: string
  limit: number
  offset: number
}

export function useUsage(filters: UsageFilters) {
  return useQuery({
    queryKey: ['usage', 'list', filters],
    queryFn: ({ signal }) => api.get<Schema<'Page_UsageOut_'>>('/usage', { query: filters, signal }),
    placeholderData: keepPreviousData,
    enabled: filters.since !== '',
  })
}

export function useBudgets() {
  return useQuery({
    queryKey: ['budgets'],
    queryFn: ({ signal }) => api.get<Schema<'BudgetsOut'>>('/budgets', { signal }),
  })
}

export function useSaveBudgets() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (limits: BudgetInput[]) => api.put<Schema<'BudgetsOut'>>('/budgets', { limits }),
    onSuccess: (saved) => {
      client.setQueryData(['budgets'], saved)
      return Promise.all(['overview', 'audit-logs'].map((key) => client.invalidateQueries({ queryKey: [key] })))
    },
  })
}

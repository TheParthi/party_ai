import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { api } from '@/lib/api'

export type Route = Schema<'RouteOut'>
export type RouteInput = Schema<'RouteInput'>

export function useRoutes() {
  return useQuery({
    queryKey: ['routing'],
    queryFn: ({ signal }) => api.get<Route[]>('/routing', { signal }),
  })
}

export function useSaveRoute(taskType: Route['task_type']) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: RouteInput) => api.put<Route>(`/routing/${taskType}`, input),
    onSuccess: () =>
      Promise.all(['routing', 'overview', 'audit-logs'].map((key) => client.invalidateQueries({ queryKey: [key] }))),
  })
}

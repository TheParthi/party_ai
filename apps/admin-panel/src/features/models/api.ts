import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { api } from '@/lib/api'

export type Model = Schema<'ModelOut'>
export type AvailableModel = Schema<'AvailableModel'>

export function useModels() {
  return useQuery({
    queryKey: ['models', 'list'],
    queryFn: ({ signal }) => api.get<Model[]>('/models', { signal }),
  })
}

/** Asks the provider itself, so it only runs when a form needs it. */
export function useAvailableModels(providerId: string) {
  return useQuery({
    queryKey: ['models', 'available', providerId],
    queryFn: ({ signal }) => api.get<AvailableModel[]>(`/providers/${providerId}/available-models`, { signal }),
    enabled: providerId !== '',
    staleTime: 5 * 60_000,
    retry: false,
  })
}

function useModelMutation<Input, Output>(mutationFn: (input: Input) => Promise<Output>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () =>
      Promise.all(
        ['models', 'routing', 'overview', 'budgets', 'audit-logs'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      ),
  })
}

export const useCreateModel = () =>
  useModelMutation((input: Schema<'ModelCreate'>) => api.post<Model>('/models', input))

export const useUpdateModel = () =>
  useModelMutation(({ id, ...changes }: { id: string } & Partial<Schema<'ModelUpdate'>>) =>
    api.patch<Model>(`/models/${id}`, changes),
  )

export const useValidateModel = () => useModelMutation((id: string) => api.post<Model>(`/models/${id}/validate`))

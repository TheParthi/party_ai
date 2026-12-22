import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { api } from '@/lib/api'

export type Provider = Schema<'ProviderOut'>
export type ProviderDetail = Schema<'ProviderDetail'>
export type ProviderType = Schema<'ProviderType'>
export type ConnectionTest = Schema<'ConnectionTest'>

export function useProviders() {
  return useQuery({
    queryKey: ['providers', 'list'],
    queryFn: ({ signal }) => api.get<Provider[]>('/providers', { signal }),
  })
}

export function useProvider(id: string) {
  return useQuery({
    queryKey: ['providers', 'detail', id],
    queryFn: ({ signal }) => api.get<ProviderDetail>(`/providers/${encodeURIComponent(id)}`, { signal }),
  })
}

export function useProviderTypes() {
  return useQuery({
    queryKey: ['provider-types'],
    queryFn: ({ signal }) => api.get<ProviderType[]>('/provider-types', { signal }),
    staleTime: Infinity,
  })
}

/** A provider's state decides which models can answer, so nearly every page shows part of it. */
const AFFECTED = ['providers', 'models', 'routing', 'overview', 'audit-logs']

function useProviderMutation<Input, Output>(mutationFn: (input: Input) => Promise<Output>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn,
    // Forget the input as soon as the form closes: it can be an API key.
    gcTime: 0,
    // A failed test changes the provider's state too.
    onSettled: () => Promise.all(AFFECTED.map((key) => client.invalidateQueries({ queryKey: [key] }))),
  })
}

export const useCreateProvider = () =>
  useProviderMutation((input: Schema<'ProviderCreate'>) => api.post<Provider>('/providers', input))

export const useUpdateProvider = (id: string) =>
  useProviderMutation((input: Schema<'ProviderUpdate'>) => api.patch<Provider>(`/providers/${id}`, input))

export const useTestProvider = (id: string) =>
  useProviderMutation(() => api.post<ConnectionTest>(`/providers/${id}/test`))

export const useSetProviderEnabled = (id: string) =>
  useProviderMutation((on: boolean) => api.post<Provider>(`/providers/${id}/${on ? 'enable' : 'disable'}`))

export const useRevokeKey = (id: string) =>
  useProviderMutation(() => api.delete<Provider>(`/providers/${id}/credentials`))

export type KeyMode = 'add' | 'switch' | 'replace'

/** Save a key and test it. `switch` tests first and keeps the old key when the new one does not work. */
export const useSaveKey = (id: string) =>
  useProviderMutation(async ({ mode, key }: { mode: KeyMode; key: string }): Promise<ConnectionTest> => {
    const path = `/providers/${id}/credentials`
    if (mode === 'switch') return (await api.post<Schema<'RotationResult'>>(`${path}/rotate`, { api_key: key })).test
    if (mode === 'add') await api.post(path, { api_key: key })
    else await api.patch(path, { api_key: key })
    return api.post<ConnectionTest>(`/providers/${id}/test`)
  })

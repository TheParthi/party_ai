import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { api } from '@/lib/api'

export type User = Schema<'PersonOut'>
export type UserDetail = Schema<'UserDetail'>

export type UserFilters = { search: string; role: string; status: string; limit: number; offset: number }

export function useUsers(filters: UserFilters) {
  return useQuery({
    queryKey: ['users', 'list', filters],
    queryFn: ({ signal }) => api.get<Schema<'Page_PersonOut_'>>('/users', { query: filters, signal }),
    placeholderData: keepPreviousData,
  })
}

export function useUser(id: string) {
  return useQuery({
    queryKey: ['users', 'detail', id],
    queryFn: ({ signal }) => api.get<UserDetail>(`/users/${encodeURIComponent(id)}`, { signal }),
  })
}

/** Every change to an account also changes the lists, the counts and the audit trail. */
function useUserMutation<Input, Output>(mutationFn: (input: Input) => Promise<Output>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () =>
      Promise.all(['users', 'overview', 'audit-logs'].map((key) => client.invalidateQueries({ queryKey: [key] }))),
  })
}

export const useCreateUser = () =>
  useUserMutation((input: Schema<'UserCreate'>) => api.post<User>('/users', input))

export const useSetUserActive = (id: string) =>
  useUserMutation((active: boolean) => api.post<User>(`/users/${id}/${active ? 'activate' : 'deactivate'}`))

export const useChangeRole = (id: string) =>
  useUserMutation((role: Schema<'RoleName'>) => api.put<User>(`/users/${id}/role`, { role }))

export const useSetPassword = (id: string) =>
  useUserMutation((password: string) => api.put<void>(`/users/${id}/password`, { password }))

export const useRevokeSessions = (id: string) =>
  useUserMutation(() => api.post<Schema<'RevokedSessions'>>(`/users/${id}/revoke-sessions`))

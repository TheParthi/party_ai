import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { api } from '@/lib/api'

export type Plan = Schema<'PlanDetail'>
export type PlanFields = Schema<'PlanFields'>
export type Product = Schema<'Product'>
export type Order = Schema<'AdminOrder'>
export type Customer = Schema<'CustomerOut'>
export type UserAccess = Schema<'UserAccess'>
export type Grant = Schema<'GrantOut'>
export type Subscription = Schema<'SubscriptionOut'>

export function usePlans() {
  return useQuery({
    queryKey: ['plans'],
    queryFn: ({ signal }) => api.get<Plan[]>('/plans', { signal }),
  })
}

type OrderFilters = { status: string; limit: number; offset: number }

export function useOrders(filters: OrderFilters) {
  return useQuery({
    queryKey: ['orders', 'list', filters],
    queryFn: ({ signal }) =>
      api.get<Schema<'Page_AdminOrder_'>>('/orders', {
        query: filters,
        signal,
      }),
    placeholderData: keepPreviousData,
  })
}

/** Whether people can pay on the website. The server asks Razorpay each time, so it is not asked for often. */
export function usePaymentStatus() {
  return useQuery({
    queryKey: ['payments', 'status'],
    queryFn: ({ signal }) => api.get<Schema<'PaymentStatus'>>('/payments/status', { signal }),
    staleTime: 60_000,
  })
}

/** How many orders wait for their payment to be confirmed. Shown in the navigation, so it is asked for now and then. */
export function useWaitingOrders() {
  const { data } = useQuery({
    queryKey: ['orders', 'waiting'],
    queryFn: async ({ signal }) =>
      (
        await api.get<Schema<'Page_AdminOrder_'>>('/orders', {
          query: { status: 'PENDING', limit: 1 },
          signal,
        })
      ).total,
    refetchInterval: 60_000,
    // The number is an extra. A page must not wait for it or complain about it.
    retry: false,
  })
  return data ?? 0
}

export function useCustomers(filters: { search: string; limit: number; offset: number }) {
  return useQuery({
    queryKey: ['customers', filters],
    queryFn: ({ signal }) =>
      api.get<Schema<'Page_CustomerOut_'>>('/customers', {
        query: filters,
        signal,
      }),
    placeholderData: keepPreviousData,
  })
}

export function useUserAccess(userId: string) {
  return useQuery({
    queryKey: ['access', userId],
    queryFn: ({ signal }) => api.get<UserAccess>(`/users/${userId}/access`, { signal }),
  })
}

/** Plans, orders and allowances depend on each other, so a change to one refreshes them all. */
function useSalesMutation<Input, Output>(mutationFn: (input: Input) => Promise<Output>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn,
    // After a refusal too: somebody else may have settled the order.
    onSettled: () =>
      Promise.all(
        ['plans', 'orders', 'customers', 'access', 'audit-logs', 'overview'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      ),
  })
}

export const useCreatePlan = () =>
  useSalesMutation((input: Schema<'PlanCreate'>) => api.post<Schema<'PlanOut'>>('/plans', input))

export const useUpdatePlan = (id: string) =>
  useSalesMutation((input: PlanFields) => api.put<Schema<'PlanOut'>>(`/plans/${id}`, input))

export const useDeletePlan = (id: string) => useSalesMutation(() => api.delete<undefined>(`/plans/${id}`))

export const useSettleOrder = (id: string) =>
  useSalesMutation(({ paid, reference }: { paid: boolean; reference: string }) =>
    api.post<undefined>(`/orders/${id}/${paid ? 'confirm' : 'decline'}`, {
      reference,
    }),
  )

export const useGiveExtra = (userId: string) =>
  useSalesMutation((input: Schema<'GrantInput'>) => api.post<UserAccess>(`/users/${userId}/grants`, input))

export const useTakeBack = (userId: string) =>
  useSalesMutation((grantId: string) => api.delete<UserAccess>(`/users/${userId}/grants/${grantId}`))

export const useGivePlan = (userId: string) =>
  useSalesMutation((input: Schema<'SubscriptionInput'>) =>
    api.post<UserAccess>(`/users/${userId}/subscriptions`, input),
  )

export const useEndPlan = (userId: string) =>
  useSalesMutation((id: string) => api.post<UserAccess>(`/users/${userId}/subscriptions/${id}/end`))

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { api } from '@/lib/api'
import { useSession } from '@/lib/session'

export type Account = Schema<'Account'>
export type Access = Schema<'ProductAccess'>
export type Allowance = Schema<'Allowance'>
export type Order = Schema<'OrderOut'>

/** Only asked for when somebody is signed in. */
export function useAccount() {
  const signedIn = useSession().status === 'signed-in'
  return useQuery({
    queryKey: ['account'],
    queryFn: ({ signal }) => api.get<Account>('/account', { signal }),
    enabled: signedIn,
    // The apps count while this page is open in another window.
    refetchOnWindowFocus: 'always',
  })
}

export function useOrderPlan() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (plan_id: string) => api.post<Order>('/account/orders', { plan_id }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['account'] }),
  })
}

const GIVE_UP_AFTER = 40

/**
 * Asks Razorpay about a payment that the browser lost sight of, for example when somebody paid in an app on the
 * phone and then closed the page. `every` (milliseconds) asks again until it has arrived.
 */
export function usePaymentCheck(orderId: string | undefined, every?: number) {
  const client = useQueryClient()
  return useQuery({
    queryKey: ['payment', orderId],
    queryFn: async () => {
      const order = await api.post<Order>(`/account/orders/${orderId}/payment/check`)
      if (order.status !== 'PENDING') void client.invalidateQueries({ queryKey: ['account'] })
      return order
    },
    enabled: orderId !== undefined,
    refetchInterval: ({ state }) =>
      every && state.data?.status !== 'PAID' && state.dataUpdateCount + state.errorUpdateCount < GIVE_UP_AFTER
        ? every
        : false,
  }).data
}

export function useCancelOrder() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/account/orders/${id}`),
    // Also after a failure: an administrator may have settled it in the meantime.
    onSettled: () => client.invalidateQueries({ queryKey: ['account'] }),
  })
}

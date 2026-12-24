import { RotateCw } from 'lucide-react'
import { toast } from 'sonner'
import type { Schema } from '@quickassist/shared-types'
import { Button } from '@/components/ui/button'
import { LoadingNote, Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/ui/states'
import { StatusBadge, type StatusTone } from '@/components/ui/status-badge'
import { Switch } from '@/components/ui/switch'
import { useSaveSettings } from '@/features/settings/api'
import { usePaymentStatus } from './api'

const KEYS = 'RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in the file .env on the server'

function describe({ mode, problem }: Schema<'PaymentStatus'>): { tone: StatusTone; title: string; text: string } {
  if (mode === 'OFF')
    return {
      tone: 'neutral',
      title: 'Not set up',
      text: `Make two API keys in your Razorpay dashboard, enter them as ${KEYS}, and restart the server. Until then people pay you directly.`,
    }
  if (problem === 'KEYS_REFUSED')
    return {
      tone: 'danger',
      title: 'Razorpay refuses the keys',
      text: `Nobody can pay on the website. Make new keys in your Razorpay dashboard, change ${KEYS}, and restart the server.`,
    }
  if (problem === 'NOT_REACHED')
    return {
      tone: 'warning',
      title: 'Razorpay does not answer as it should',
      text: 'People may not be able to pay on the website until it does. This is often over after some minutes.',
    }
  if (mode === 'TEST')
    return {
      tone: 'warning',
      title: 'Test mode',
      text: `Everything works, but no real money moves, and the website says so. Before you sell, put your live keys in the place of ${KEYS}.`,
    }
  return {
    tone: 'success',
    title: 'Takes real money',
    text: 'Payments go to your Razorpay account. To give money back, refund the payment there, and end the plan of the person under Users.',
  }
}

/** Whether people can pay on the website, what stands in the way, and the switch to stop it. */
export function OnlinePayment({ on }: { on: boolean | undefined }) {
  const { data, error, refetch, isFetching } = usePaymentStatus()
  const save = useSaveSettings()
  if (error && !data) {
    return (
      <ErrorState
        title="The state of the payments could not be loaded"
        error={error}
        onRetry={() => void refetch()}
        retrying={isFetching}
        className="pt-0"
      />
    )
  }
  if (!data) {
    return (
      <div className="max-w-md space-y-3">
        <LoadingNote>Asking Razorpay</LoadingNote>
        <Skeleton className="w-32" />
        <Skeleton className="h-12" />
      </div>
    )
  }
  const { tone, title, text } = describe(data)

  function set(value: boolean) {
    save.mutate(
      { online_payment_enabled: value },
      {
        onSuccess: () =>
          toast.success(value ? 'People can pay on the website' : 'People now order and pay you directly'),
        onError: (failure) => toast.error('This could not be changed', { description: failure.message }),
      },
    )
  }

  return (
    <div className="max-w-2xl space-y-5">
      <div role="status" className="space-y-1">
        <StatusBadge tone={tone} className="font-medium">
          {title}
        </StatusBadge>
        <p className="max-w-prose text-sm wrap-anywhere text-muted">{text}</p>
      </div>
      {data.problem && (
        <Button onClick={() => void refetch()} pending={isFetching}>
          {!isFetching && <RotateCw aria-hidden />}
          Ask Razorpay again
        </Button>
      )}
      {data.mode !== 'OFF' && on !== undefined && (
        <div className="flex items-start justify-between gap-4 rounded-control bg-sunken px-3.5 py-3 text-sm">
          <label htmlFor="online-payment" className="min-w-0">
            <span className="font-medium">People pay on the website</span>
            <span className="block text-muted">
              {on ? 'Turn it off to stop taking payments. The keys stay.' : 'Off: people order and pay you directly.'}
            </span>
          </label>
          <Switch id="online-payment" checked={on} disabled={save.isPending} onCheckedChange={set} />
        </div>
      )}
    </div>
  )
}

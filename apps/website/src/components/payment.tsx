import { Notice } from '@quickassist/ui/states'
import { useAccount } from '@/features/account/api'
import { useSite } from '@/features/site/api'

/** How to pay, in the words an administrator wrote. Line breaks count: it is often an account number and a name. */
export function PaymentNote() {
  const account = useAccount().data
  if (!account) return null
  const { payment_note: note, support_email: email } = account
  if (note.trim())
    return <p className="rounded-control bg-under px-4 py-3.5 whitespace-pre-line wrap-anywhere">{note}</p>
  return (
    <p className="rounded-control bg-under px-4 py-3.5">
      {email ? (
        <>
          Write to{' '}
          <a href={`mailto:${email}`} className="link">
            {email}
          </a>{' '}
          and ask how to pay.
        </>
      ) : (
        'The way to pay will be shown here as soon as it is set up. Your order is kept until then.'
      )}
    </p>
  )
}

/** Nobody can pay on the website before the server says so. */
export const useOnlinePayment = () => useSite().data?.online_payment ?? 'OFF'

/** Only with the test keys of Razorpay, which a published site cannot have. */
export function TestMode() {
  if (useOnlinePayment() !== 'TEST') return null
  return (
    <Notice tone="warning">
      Test mode: no real money is taken. In the next window choose Netbanking and any bank, then press Success.
    </Notice>
  )
}

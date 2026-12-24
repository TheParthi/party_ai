import { lazy, Suspense } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useOnlinePayment } from '@/components/payment'
import { Lead } from '@/components/question'
import { Selected } from '@/components/selected'
import { entrance } from '@/lib/return-path'
import { useSession } from '@/lib/session'
import { usePage } from '@/lib/use-page'
import { useSite } from '../site/api'
import { orderPath } from './plan-action'
import { PriceList } from './price-list'

const OrderDialog = lazy(() => import('./order-dialog').then(({ OrderDialog }) => ({ default: OrderDialog })))

export function Component() {
  usePage(
    'Prices',
    'What Party costs: the plans of the browser extension and of the Windows app, each with a free one.',
  )
  return (
    <>
      <div className="page pt-8 pb-24 md:pt-14 md:pb-32">
        <h1 className="type-question">
          <Selected>What does it cost?</Selected>
        </h1>
        <Lead className="mt-8 mb-14 md:mb-20">
          The extension and the Windows app are two products with two prices. Buy one, or both, or stay with Free.
        </Lead>
        <PriceList onChoose={useChoose().choose} />
      </div>
      <HowItWorks />
      <ChosenPlan />
    </>
  )
}

/** The chosen plan is part of the address, so it survives signing up. */
function useChoose() {
  const navigate = useNavigate()
  return {
    choose: (plan: { id: string }) => void navigate(orderPath(plan), { preventScrollReset: true }),
    close: () => void navigate('/pricing', { replace: true, preventScrollReset: true }),
  }
}

function ChosenPlan() {
  const [params] = useSearchParams()
  const signedIn = useSession().status === 'signed-in'
  const { close } = useChoose()
  const id = params.get('plan')
  const product = useSite().data?.products.find(({ plans }) => plans.some((plan) => plan.id === id))
  const plan = product?.plans.find((one) => one.id === id)
  if (!signedIn || !plan || plan.is_free || product?.free_for_all) return null
  return (
    <Suspense>
      <OrderDialog key={plan.id} plan={plan} onClose={close} />
    </Suspense>
  )
}

const HERE = [
  { title: 'You choose', text: 'Make a free account and choose a plan. You see once more what is in it.' },
  { title: 'You pay', text: 'By UPI, card or your bank, in a window of Razorpay. Party never sees your card.' },
  { title: 'It runs', text: 'Your plan starts as soon as the payment has arrived. The days count from then on.' },
]
const BY_A_PERSON = [
  { title: 'You order', text: 'Choose a plan. Nothing is charged, and no card is asked for.' },
  { title: 'You pay', text: 'Your account then shows how to pay. The order waits until the payment has arrived.' },
  {
    title: 'A person switches it on',
    text: 'Somebody sees the payment and starts your plan. The days count from then on.',
  },
]

function HowItWorks() {
  const email = useSite().data?.support_email
  const session = useSession()
  const steps = useOnlinePayment() === 'OFF' ? BY_A_PERSON : HERE
  return (
    <section aria-label="How do I pay?" className="bg-moss">
      <div className="page pb-24 md:pb-32">
        <h2 className="question-seam type-question">
          <Selected>How do I pay?</Selected>
        </h2>
        <ol className="mt-8 grid gap-x-12 gap-y-8 md:ml-[8%] md:grid-cols-3">
          {steps.map(({ title, text }, index) => (
            <li key={title} className="border-t border-control pt-4">
              <h3 className="text-xl font-semibold">
                {index + 1}. {title}
              </h3>
              <p className="mt-2 text-lg">{text}</p>
            </li>
          ))}
        </ol>
        <div className="mt-12 max-w-2xl space-y-3 text-lg md:ml-[8%]">
          <p>A plan does not renew by itself. When its days are over you are on Free again, and nothing more is due.</p>
          {session.status !== 'signed-in' && (
            <p>
              Free starts anew every period.{' '}
              <Link to={entrance('/signup')} className="link">
                Make a free account
              </Link>{' '}
              to begin with it.
            </p>
          )}
          {email && (
            <p>
              Another question about paying? Write to{' '}
              <a href={`mailto:${email}`} className="link">
                {email}
              </a>
              .
            </p>
          )}
        </div>
      </div>
    </section>
  )
}

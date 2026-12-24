import { countOf } from '@quickassist/ui/lib/format'
import { MailTo, To } from '@/components/links'
import { Named } from '@/components/named'
import { usePage } from '@/lib/use-page'
import type { PublicSite } from '../site/api'
import { Cases, ReadingPage, Text, type Reading } from './reading-page'

export function Component() {
  usePage('Refunds', 'When you get your money back from Party, how to ask for it, and how long it takes.')
  return <ReadingPage question="Can I get my money back?" read={read} changed="24 December 2026" />
}

const read = (site: PublicSite): Reading => {
  const email = site.support_email
  const online = site.online_payment !== 'OFF'
  const days = countOf(site.refund_days, 'day')
  const isFree = site.products.every(({ plans }) => plans.some((plan) => plan.is_free))
  return {
    lead: 'Yes, if you paid too much, if your plan did not start, or if Party does not do what this website says and we cannot repair it.',
    rest: `In the last case, tell us within ${days} after you paid. The money goes back the way it came.`,
    parts: [
      {
        id: 'yes',
        title: 'When do I get a refund?',
        content: (
          <Text>
            <Cases>
              <li>You were charged twice, or more than the price. Always, whenever you notice it.</li>
              <li>
                Your money is gone, but your plan did not start. Wait a day first: some banks report a payment late, and
                the plan then starts by itself.
              </li>
              <li>
                Party does not do what this website says, on a computer that it is made for, and we cannot repair it.
                Tell us within {days} after you paid.
              </li>
              <li>
                We close your account although you broke no rule, or we stop Party for good. You get back the part of
                your plan that you could not use.
              </li>
            </Cases>
          </Text>
        ),
      },
      {
        id: 'no',
        title: 'When do I not get a refund?',
        content: (
          <Text>
            <Cases>
              <li>
                You have changed your mind.
                {isFree && ' Each product has a free plan, so that you can try it before you pay.'}
              </li>
              <li>An answer was wrong. AI models make mistakes, and nobody can promise otherwise.</li>
              <li>You chose another plan while one was running. The new one takes its place at once.</li>
              <li>You deleted your account while a plan was running.</li>
              <li>
                We closed your account because you broke the <To to="/terms">terms</To>.
              </li>
            </Cases>
            <p>What the law gives you as a customer stays yours, whatever is written here.</p>
          </Text>
        ),
      },
      {
        id: 'ask',
        title: 'How do I ask for it?',
        content: (
          <Text>
            <p>
              {email ? (
                <>
                  Write to <MailTo email={email} />
                </>
              ) : (
                <>
                  There is no address for questions yet. As soon as there is one, it is on the page{' '}
                  <To to="/contact">Contact</To>. Then write
                </>
              )}{' '}
              from the address of your account. Say which plan it was, what went wrong, and the day, the amount and the
              number of the payment.
            </p>
            <p>
              {online ? (
                <>
                  When the plan runs, the number is in your <To to="/account#orders">account</To>, under Orders. When it
                  does not, take the number in the message of your bank or your UPI app.
                </>
              ) : (
                'The number is in the message of your bank or your UPI app.'
              )}
            </p>
          </Text>
        ),
      },
      {
        id: 'time',
        title: 'How long does it take?',
        content: (
          <Text>
            <p>
              We write back to you within 48 hours, look at your order, and tell you within a month what we do.{' '}
              {online
                ? 'Once we have sent the money, Razorpay and your bank need 5 to 7 working days. It arrives where it came from: on the same card, in the same bank account or in the same UPI app.'
                : 'The money goes to the account from which you paid.'}
            </p>
            <p>The plan ends when the money is on its way back.</p>
          </Text>
        ),
      },
      {
        id: 'order',
        title: 'Can I take back an order?',
        content: (
          <Text>
            <p>
              Yes, as long as you have not paid it. Open your <To to="/account#orders">account</To> and press{' '}
              <Named>Take back this order</Named>. It costs nothing.
            </p>
          </Text>
        ),
      },
      {
        id: 'cancel',
        title: 'Do I have to cancel a plan?',
        content: (
          <Text>
            <p>
              No. A plan ends after its days and does not renew by itself. No money is taken unless you pay another
              time.
            </p>
          </Text>
        ),
      },
      {
        id: 'delivery',
        title: 'When do I get what I paid for?',
        content: (
          <Text>
            <p>
              {online
                ? 'At once. The plan starts when the payment has arrived, which usually takes seconds.'
                : 'The plan starts when a person has checked your payment.'}{' '}
              Nothing comes by post: both programs are on the page <To to="/download">Download</To>.
            </p>
          </Text>
        ),
      },
    ],
  }
}

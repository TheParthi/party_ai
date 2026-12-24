import type { ReactNode } from 'react'
import { Notice } from '@quickassist/ui/states'
import { MailTo, To } from '@/components/links'
import { usePage } from '@/lib/use-page'
import type { PublicSite } from '../site/api'
import { Owner } from './owner'
import { Case, ReadingPage, Text, type Reading } from './reading-page'

export function Component() {
  usePage('Contact', 'How to reach the people behind Party, what to write, and who takes complaints.')
  return <ReadingPage question="How do I reach you?" read={read} />
}

const read = (site: PublicSite): Reading => {
  const { support_email: email, support_phone: phone, complaints_person: person } = site
  const online = site.online_payment !== 'OFF'
  return {
    lead: email ? (
      <>
        Write to <MailTo email={email} />
        {phone && (
          <>
            , or call <Phone number={phone} />
          </>
        )}
        .
      </>
    ) : phone ? (
      <>
        Call <Phone number={phone} />.
      </>
    ) : (
      'There is no address for questions yet. It will be shown here.'
    ),
    rest: 'Say which program you use, what you pressed and what you saw. Never send your password: we do not need it.',
    parts: [
      {
        id: 'address',
        title: 'Where are you?',
        content: (
          <Text>
            <dl className="space-y-4">
              {email && (
                <Row name="Email">
                  <MailTo email={email} />
                </Row>
              )}
              {phone && (
                <Row name="Phone">
                  <Phone number={phone} />
                </Row>
              )}
              <Row name="By post">
                <Owner site={site} />
              </Row>
            </dl>
          </Text>
        ),
      },
      {
        id: 'write',
        title: 'What should I write?',
        content: (
          <div className="max-w-2xl space-y-7">
            <Case title="I have paid, but my plan does not run">
              {online ? (
                <>
                  Do not pay again. Open your <To to="/account">account</To> first: it asks Razorpay about the payment,
                  and some banks report late. When nothing has happened after a day, send us the day, the amount and the
                  number of the payment. They are in the message that you got from your bank or your UPI app.
                </>
              ) : (
                'A person checks every payment and then switches the plan on. When it takes longer than a day, send us the day, the amount and the number of the payment.'
              )}
            </Case>
            <Case title="I want my money back">
              The page <To to="/refunds">Refunds</To> says when you get it and what to write.
            </Case>
            <Case title="I have forgotten my password">
              {site.password_links ? (
                <>
                  You do not have to write. <To to="/forgot-password">Get a link</To> and choose a new one.
                </>
              ) : (
                'Write from the address of your account, and we set a new one.'
              )}
            </Case>
            <Case title="Something does not work">
              Tell us whether it is the extension or the Windows app, what you pressed and what you saw. A picture of it
              helps.
            </Case>
            <Case title="I have a question about my data">
              Most answers are on the page <To to="/privacy">Privacy</To>. To get a copy of what we have about you,
              write from the address of your account.
            </Case>
          </div>
        ),
      },
      {
        id: 'complaints',
        title: 'Who takes complaints?',
        content: (
          <Text>
            {person ? (
              <>
                <p>
                  <strong className="font-semibold">{person}</strong>, grievance officer.
                </p>
                <p>
                  {email ? (
                    <>
                      Write to <MailTo email={email} />
                    </>
                  ) : (
                    'Write to the address above'
                  )}{' '}
                  with that name in the first line. Say what went wrong and what you want us to do.
                </p>
              </>
            ) : (
              <Notice tone="warning">The person who takes complaints has not been entered here yet.</Notice>
            )}
            <p>We confirm every complaint within 48 hours and settle it within a month.</p>
          </Text>
        ),
      },
    ],
  }
}

const Row = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="grid gap-x-6 sm:grid-cols-[7rem_minmax(0,1fr)]">
    <dt className="text-muted">{name}</dt>
    <dd className="space-y-3">{children}</dd>
  </div>
)

const Phone = ({ number }: { number: string }) => (
  <a href={`tel:${number.replace(/[^\d+]/g, '')}`} className="link whitespace-nowrap">
    {number}
  </a>
)

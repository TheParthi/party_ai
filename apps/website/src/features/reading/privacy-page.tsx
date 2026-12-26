import type { ReactNode } from 'react'
import { countOf, listOf } from '@quickassist/ui/lib/format'
import { MailTo, To } from '@/components/links'
import { usePage } from '@/lib/use-page'
import type { PublicSite } from '../site/api'
import { Owner } from './owner'
import { Cases, ReadingPage, Text, type Reading } from './reading-page'

export function Component() {
  usePage('Privacy', 'What Party sends and to whom, what it keeps and for how long, and how you delete it.')
  return <ReadingPage question="What happens to my data?" read={read} changed="26 December 2026" />
}

const read = (site: PublicSite): Reading => {
  const { support_email: email, conversation_days: days, ai_providers: providers } = site
  const kept = days === null ? 'until you delete them' : `for ${countOf(days, 'day')} after you last used them`
  return {
    lead: 'What you ask goes through our server to an AI company, which writes the answer. Nothing is sent before you press a key.',
    rest: `We keep your conversations ${kept}, and never the sound or the text of a call. There is no advertising here, and nobody counts your visits.`,
    parts: [
      {
        id: 'who',
        title: 'Who is responsible?',
        content: (
          <Text>
            <Owner site={site} />
            <p>
              {email ? (
                <>
                  For questions about your data, write to <MailTo email={email} />.
                </>
              ) : (
                'There is no address for questions yet. It will be shown here.'
              )}
            </p>
          </Text>
        ),
      },
      {
        id: 'pages',
        title: 'What does the extension do on the pages I open?',
        content: (
          <Text>
            <p>
              It is on every website from the day you install it. The browser says that it can read and change your data
              on all websites. It waits there for your keys. It takes the text you selected when you press a key or a
              button of Party, and sends nothing before that.
            </p>
            <p>In the settings of the extension you can turn the keys off for one website or for all of them.</p>
          </Text>
        ),
      },
      {
        id: 'sent',
        title: 'What is sent for an answer?',
        content: (
          <Text>
            <p>
              Only what the answer needs, and only when you press a key, press Send or start listening to a call. It
              goes to our server and from there to{' '}
              {providers.length > 0
                ? `one of the AI companies that Party uses at the moment: ${listOf(providers)}.`
                : 'the AI company that writes the answer.'}
            </p>
            <Cases>
              <li>Your question, and earlier messages of the same conversation or notes about them.</li>
              <li>
                With text from a web page: the paragraphs around it, the title and the address of the page. With text
                from another program: the title of its window.
              </li>
              <li>
                A picture that you took or chose, without the place and the camera it came from. Alt+X in the extension
                takes everything you see of the page, and Ctrl+2 in the Windows app takes the whole screen. Both are
                sent at once, so look at what is open before you press them.
              </li>
              <li>
                In a call: the question, up to 8,000 characters that were said before it, and your note. The Windows app
                does this by itself for every question it hears, unless you turn that off before you start. The
                extension does it when you press the button for a question, or by itself for every question if you turn
                that on. The sound goes to our own server, never to an AI company.
              </li>
              <li>
                Your resume, if you upload one: its text, once, without email addresses, phone numbers and links. Your
                name can be in it. Party keeps your field and nearly everything the resume says about your work,
                projects, skills and studies, up to 12,000 characters. Later questions carry both, but not when a text
                is only translated, rewritten, improved or summarized. You see both in the settings of the programs and
                can change or clear them.
              </li>
            </Cases>
            <p>
              The name of your account, your email address and your password are never sent there. How long an AI
              company keeps a text, and whether it learns from it, is decided by its own rules. Its computers can be in
              another country. Do not send anything that must stay secret.
            </p>
          </Text>
        ),
      },
      {
        id: 'kept',
        title: 'What do you keep, and how long?',
        content: <Kept site={site} />,
      },
      {
        id: 'others',
        title: 'Who else gets something?',
        content: (
          <Text>
            <Cases>
              {site.google_sign_in && (
                <li>
                  Google, if you sign in with it: that you sign in to Party, and when. Google tells us your name, your
                  email address and the number of your account there, and nothing else. We never get your password at
                  Google, or anything you keep there.
                </li>
              )}
              {site.online_payment !== 'OFF' && (
                <li>
                  Razorpay, when you pay: your name, your email address, the plan and its price. It asks you for a
                  mobile number and for your card, bank or UPI details. It shows us the mobile number and how you paid:
                  your UPI ID, your bank, or the name and the last four digits on your card. We never get the whole card
                  number, its code or a PIN.
                </li>
              )}
              <li>The company whose computers our server runs on. The data is stored there.</li>
              {site.password_links && (
                <li>The company that delivers our emails: your email address, when you ask for a new password.</li>
              )}
              <li>Courts and authorities, when the law orders us to.</li>
            </Cases>
            <p>Nobody else. Your data is not sold.</p>
          </Text>
        ),
      },
      {
        id: 'cookies',
        title: 'What about cookies?',
        content: (
          <Text>
            <p>
              There are two, and only after you have signed in. They keep you signed in and end when you sign out, or
              after 14 days without a visit.
              {site.google_sign_in &&
                ' While you sign in with Google there is a third one, for ten minutes at most.'}{' '}
              This website shows no advertising, counts no visits and loads nothing from other companies
              {site.online_payment !== 'OFF' && ', except the window of Razorpay when you pay'}.
            </p>
          </Text>
        ),
      },
      {
        id: 'calls',
        title: 'What about other people in a call?',
        content: (
          <Text>
            <p>
              Our own server turns what they say into text and shows it to you. The sound is gone after that, and the
              text is only on your screen until you clear it. For an answer, a part of the text goes to an AI company,
              as described above.
            </p>
            <p>Tell the others before you listen. In many places the law requires that they agree.</p>
          </Text>
        ),
      },
      {
        id: 'rights',
        title: 'What can I do with my data?',
        content: (
          <Text>
            <Cases>
              <li>See it: your conversations are in both programs, your plans and orders in your account.</li>
              <li>
                Correct it: your name in the <To to="/account/settings">settings</To>, your field and what Party knows
                about you in the settings of the programs.
              </li>
              <li>
                Delete it: one conversation, all of them, or your <To to="/account/settings#leave">whole account</To>.
              </li>
              <li>Get a copy of it, or ask anything else: write to us from the address of your account.</li>
              <li>
                Complain: first to <To to="/contact#complaints">the person who takes complaints</To>, and also to the
                authority for data protection where you live.
              </li>
            </Cases>
          </Text>
        ),
      },
      {
        id: 'safe',
        title: 'How is it protected?',
        content: (
          <Text>
            <p>
              Your password is stored in a form from which nobody can read it. In Party, only you can open your
              conversations, your pictures and what Party knows about you: our administrators do not get to see them
              there.
            </p>
            <p>
              They are not encrypted in our database, though. Whoever runs the server could read them there. If somebody
              gets at your data who should not, we tell you.
            </p>
          </Text>
        ),
      },
      {
        id: 'children',
        title: 'Is it for children?',
        content: (
          <Text>
            <p>No. Party is for people who are 18 or older.</p>
          </Text>
        ),
      },
      {
        id: 'changes',
        title: 'Can this text change?',
        content: (
          <Text>
            <p>Yes, when Party changes. The new text is then on this page, with its date.</p>
          </Text>
        ),
      },
    ],
  }
}

function Kept({ site: { conversation_days: days, image_days } }: { site: PublicSite }) {
  const rows: [what: ReactNode, why: string, time: string][] = [
    [
      'Name, email address and password, and the number of your Google account if you sign in with it',
      'So that you can sign in',
      'Until you delete your account',
    ],
    [
      'Settings, your field and what Party knows about you, also from your resume',
      'So that answers fit you',
      'Until you change or clear them, or delete your account. The file of the resume is not kept',
    ],
    [
      'Conversations',
      'So that you can open them again',
      days === null
        ? 'Until you delete them'
        : `${countOf(days, 'day')} after you last used them, or until you delete them`,
    ],
    [
      'Pictures',
      'To answer the question about them',
      `Gone after the answer. If you turn on "Keep pictures with conversations": ${countOf(image_days, 'day')}`,
    ],
    ['Sound and text of a call', 'To show you what was said', 'Never stored'],
    [
      'What you used: the time, the kind of question, the AI model, the size and the cost',
      'To count your limit and our costs',
      'Always, but without what it was about. When your account is deleted, nothing says that it was yours',
    ],
    [
      'Orders and payments: plan, amount, day and payment number',
      'For our books',
      'Always. When your account is deleted, your name is no longer with them',
    ],
    [
      'When you signed in, from which network address and with which browser',
      'So that a stranger in your account can be noticed',
      'Which browser: until 30 days after you are signed out. The rest: until you delete your account',
    ],
    ['Failed sign-ins with an address that has no account', 'To stop somebody who guesses passwords', '30 days'],
    [
      'Technical notes of the server: time, page and network address',
      'To find mistakes',
      'Until newer ones take their place',
    ],
    [
      'Copies of all this',
      'For the day on which our server breaks',
      'Until a newer copy takes their place. Until then they also hold what you have deleted',
    ],
  ]
  return (
    <table className="w-full max-w-4xl border-collapse text-left max-md:block md:text-lg">
      <thead className="max-md:sr-only">
        <tr>
          <th scope="col" className="w-[38%] pr-8 pb-3 font-semibold">
            What
          </th>
          <th scope="col" className="w-[26%] pr-8 pb-3 font-semibold">
            Why
          </th>
          <th scope="col" className="pb-3 font-semibold">
            How long
          </th>
        </tr>
      </thead>
      <tbody className="max-md:block">
        {rows.map(([what, why, time], index) => (
          <tr key={index} className="border-t max-md:block max-md:py-4">
            <th scope="row" className="align-top font-normal max-md:block max-md:font-semibold md:py-3.5 md:pr-8">
              {what}
            </th>
            <td className="align-top text-muted max-md:block md:py-3.5 md:pr-8">{why}</td>
            <td className="align-top max-md:block md:py-3.5">{time}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

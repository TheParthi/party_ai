/** Short answers. Each one is checked against the documents of the product; change both together. */
import type { ReactNode } from 'react'
import { MailTo, To } from '@/components/links'
import { Named } from '@/components/named'

export type Topic = { id: string; title: string; answers: { question: string; answer: ReactNode }[] }

export const keys: Topic = {
  id: 'keys',
  title: 'Keys',
  answers: [
    {
      question: 'Can I choose my own keys?',
      answer: (
        <>
          <p>
            Yes, all of them. In the extension, open the panel, then <Named>Settings</Named> and{' '}
            <Named>Shortcuts</Named>. In the Windows app, open <Named>Settings</Named> and then{' '}
            <Named>Edit shortcuts</Named>. Click the keys that are shown, then press the new ones.
          </p>
          <p>
            A few keys cannot be given away, because the browser or Windows never hands them over: Ctrl+T, Ctrl+N and
            Ctrl+W in a browser, Alt+Tab, Alt+F4 and everything with the Windows key. Party says so when you press one.
          </p>
        </>
      ),
    },
    {
      question: 'Does the key still do what it did before?',
      answer: (
        <p>
          No. Where the keys of the extension are on, the page and the browser do not react to your key as well. The
          Windows app takes its keys in every program while its shortcuts are on. A key like Ctrl+P therefore no longer
          prints there, until you give it back.
        </p>
      ),
    },
  ],
}

type Facts = {
  email?: string
  /** People can pay on the website. */
  online: boolean
  /** A link for a forgotten password can be sent. */
  links: boolean
}

export const topics = ({ email, online, links }: Facts): Topic[] => [
  {
    id: 'start',
    title: 'Getting started',
    answers: [
      {
        question: 'How do I install it?',
        answer: (
          <p>
            Make an account, then open the <To to="/download">downloads</To> on your computer. The exact steps for
            Windows, Chrome and Edge are beside each file.
          </p>
        ),
      },
      {
        question: 'Why does Windows warn me about the installer?',
        answer: (
          <p>
            The installer is not signed yet, so Windows does not know who made it. Press <Named>More info</Named>, then{' '}
            <Named>Run anyway</Named>. To be sure that you have the right file, compare its SHA-256 checksum with the
            one on the download page.
          </p>
        ),
      },
      {
        question: 'I select text and press a key, but nothing happens',
        answer: (
          <>
            <p>
              The extension works on every website from the start. If a key does nothing, load the page again. Then open
              the panel and <Named>Settings</Named>: under <Named>Answers under selected text</Named>,{' '}
              <Named>On every site</Named> must be on, and the website must not be in the list of those that are turned
              off.
            </p>
            <p>
              In the Windows app, open <Named>Settings</Named> and then <Named>Edit shortcuts</Named>. The keys can be
              turned on there, and a line says when another program has taken one.
            </p>
            <p>Pages of the browser itself and its store are closed to every extension.</p>
          </>
        ),
      },
      {
        question: 'Where does it run?',
        answer: (
          <>
            <p>
              The extension runs in Chrome and Edge on Windows. On a Mac it should run, but it has not been tested
              there.
            </p>
            <p>The app is for Windows 10 and 11 only.</p>
            <p>Party does not run on phones or tablets, neither on Android nor on an iPhone or iPad.</p>
          </>
        ),
      },
    ],
  },
  {
    id: 'plans',
    title: 'Plans and paying',
    answers: [
      {
        question: 'What counts as used?',
        answer: (
          <p>
            One question about text is one text answer, one question about a picture is one picture answer, and
            listening is counted by time. An answer that failed does not count.
          </p>
        ),
      },
      {
        question: 'What happens when something is used up?',
        answer: (
          <p>
            That kind of answer stops until the next period, and everything else goes on. Your{' '}
            <To to="/account">account</To> shows the day. A bigger plan starts as soon as it is paid.
          </p>
        ),
      },
      {
        question: 'Does one plan cover both products?',
        answer: (
          <p>
            No. The extension and the Windows app have plans of their own, with their own <To to="/pricing">prices</To>.
            Your account and your conversations are the same in both.
          </p>
        ),
      },
      {
        question: 'How do I pay?',
        answer: online ? (
          <p>
            Choose a plan on the page with the <To to="/pricing">prices</To> and pay by UPI, card or your bank, in a
            window of Razorpay. The plan starts as soon as the payment has arrived. It does not renew by itself.
          </p>
        ) : (
          <p>
            You order a plan here, and your account shows how to pay. A person checks the payment and then switches the
            plan on. It does not renew by itself.
          </p>
        ),
      },
      ...(online
        ? [
            {
              question: 'I have paid, but my plan does not run',
              answer: (
                <p>
                  Do not pay again. Open your <To to="/account">account</To>: it asks Razorpay about your payment. Some
                  banks report a payment late, and your plan then starts by itself. When money has left your account and
                  nothing has happened after a day, <To to="/contact">write to us</To>.
                </p>
              ),
            },
          ]
        : []),
      {
        question: 'Can I get my money back?',
        answer: (
          <p>
            In some cases, for example when you were charged twice. All of them are on the page{' '}
            <To to="/refunds">Refunds</To>.
          </p>
        ),
      },
    ],
  },
  {
    id: 'account',
    title: 'Your account',
    answers: [
      {
        question: 'I have forgotten my password',
        answer: links ? (
          <p>
            <To to="/forgot-password">Ask for a link</To> and choose a new one. The link comes by email and works for 30
            minutes.
          </p>
        ) : email ? (
          <p>
            Write to <MailTo email={email} /> from the address of your account, and we set a new one.
          </p>
        ) : (
          <p>Nobody can send you a new one yet, because there is no address for questions. It will be shown here.</p>
        ),
      },
      {
        question: 'How do I delete my account?',
        answer: (
          <p>
            Yourself, in the <To to="/account/settings#leave">settings</To> of your account. Your conversations and
            settings go with it, and nobody can bring them back.
          </p>
        ),
      },
    ],
  },
  {
    id: 'privacy',
    title: 'What is sent and stored',
    answers: [
      {
        question: 'What is sent, and to whom?',
        answer: (
          <>
            <p>
              Nothing is sent before you press a key, press Send or start listening. Then the text or the picture goes
              to the Party server and from there to an AI company, which writes the answer. With text from a web page go
              the paragraphs around it, its title and its address. A picture of the page or of the screen shows
              everything you see there.
            </p>
            <p>
              While you listen to a call, its sound goes to the Party server, which turns it into text. It goes no
              further. In the Windows app, every question it hears goes to the AI company by itself, unless you turn
              that off before you start.
            </p>
            <p>
              The name of your account, your email address and your password never go to an AI company. If you upload a
              resume, its text is sent once, without email addresses, phone numbers and links. Your name can still be in
              it. What it says about your work and your studies is kept with your settings and goes with most later
              questions. You can read it there, change it or clear it.
            </p>
          </>
        ),
      },
      {
        question: 'What happens to my payment details?',
        answer: online ? (
          <>
            <p>
              You enter them in the window of Razorpay. We never get your whole card number, its code or a PIN. Party
              keeps the number of the payment, the amount and the day.
            </p>
            <p>
              Razorpay gets your name and your email address from us, and asks for your mobile number. It shows us that
              number and how you paid: your UPI ID, your bank, or the name and the last four digits on your card.
            </p>
          </>
        ) : (
          <p>There is no field for them on this website. We keep what you ordered, the amount and the day.</p>
        ),
      },
      {
        question: 'What is kept?',
        answer: (
          <p>
            Your conversations, so that you can open them again. You can delete them. A picture is gone after the answer
            unless you choose to keep pictures. The sound and the text of a call are never stored. How much you used is
            counted, without what it was about.
          </p>
        ),
      },
      {
        question: 'What does the AI company do with it?',
        answer: (
          <p>
            Its own rules decide how long it keeps texts and whether it learns from them. Do not send anything that must
            stay secret.
          </p>
        ),
      },
      {
        question: 'Where is all of it written down?',
        answer: (
          <p>
            On the page <To to="/privacy">Privacy</To>: what is kept and for how long, who else gets something, and how
            you delete it.
          </p>
        ),
      },
    ],
  },
  {
    id: 'calls',
    title: 'Calls and other people',
    answers: [
      {
        question: 'Can others see Party when I share my screen?',
        answer: (
          <p>
            Yes. Party is an ordinary window. Others see it when you share or record your screen, and it is listed under
            its own name in the Task Manager.
          </p>
        ),
      },
      {
        question: 'Must I tell the others before I listen to a call?',
        answer: (
          <p>
            In many places the law requires that they agree, and many companies have a rule about it. Party asks you
            every time whether they know. Ask them first.
          </p>
        ),
      },
      {
        question: 'Does it use my microphone?',
        answer: (
          <p>
            Not unless you turn it on. The Windows app hears what the computer plays, and the extension hears the tab
            with the call. Both hear the others and not you. Muting yourself in the call does not change that; use{' '}
            <Named>Pause</Named> or <Named>Stop</Named> in the bar.
          </p>
        ),
      },
      {
        question: 'May I use it in an exam?',
        answer: <p>No, not in an exam or a test that forbids help, and not in an interview that does not allow it.</p>,
      },
    ],
  },
  {
    id: 'contact',
    title: 'Contact',
    answers: [
      {
        question: 'Who can help me?',
        answer: (
          <p>
            {email ? (
              <>
                Write to <MailTo email={email} />.
              </>
            ) : (
              'There is no address for questions yet.'
            )}{' '}
            The page <To to="/contact">Contact</To> says what to write, and who takes complaints.
          </p>
        ),
      },
    ],
  },
]

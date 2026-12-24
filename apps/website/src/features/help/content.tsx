/** Short answers. Each one is checked against the documents of the product; change both together. */
import type { ReactNode } from 'react'
import { Link } from 'react-router'

export type Topic = { id: string; title: string; answers: { question: string; answer: ReactNode }[] }

const To = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link to={to} className="link">
    {children}
  </Link>
)

export const keys: Topic = {
  id: 'keys',
  title: 'Keys',
  answers: [
    {
      question: 'Can I choose my own keys?',
      answer: (
        <>
          <p>
            Yes, all of them. In the extension, open the panel, then Settings and Shortcuts. In the Windows app, open
            Settings and then Edit shortcuts. Press the keys that are shown, then the new ones.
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
          No. Where the extension answers beside text, the page and the browser do not react to your key as well. The
          Windows app takes its keys in every program while its shortcuts are on. A key like Ctrl+P therefore no longer
          prints there, until you give it back.
        </p>
      ),
    },
  ],
}

export const topics = ({ email, online }: { email?: string; online: boolean }): Topic[] => [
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
            The installer is not signed yet, so Windows does not know who made it. Press More info, then Run anyway. To
            be sure that you have the right file, compare its SHA-256 checksum with the one on the download page.
          </p>
        ),
      },
      {
        question: 'I select text and press a key, but nothing happens',
        answer: (
          <>
            <p>
              In the extension, open the panel and turn on the answers beside selected text. The browser asks for your
              permission once. Reload pages that were open before.
            </p>
            <p>
              In the Windows app, open Settings and then Edit shortcuts. The keys can be turned on there, and a line
              says when another program has taken one.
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
            <p>The app is for Windows 10 and 11 only. There is no version for the iPhone or the iPad.</p>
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
                  nothing has happened after a day, <To to="#contact">write to us</To> with the payment number.
                </p>
              ),
            },
          ]
        : []),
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
              to the Party server and from there to an AI provider, which writes the answer. With text from a web page
              go the paragraphs around it, its title and its address.
            </p>
            <p>
              Your name, your email address and your password never go to the provider. If you upload a resume, its text
              is sent once without email addresses, phone numbers and links.
            </p>
          </>
        ),
      },
      {
        question: 'What happens to my payment details?',
        answer: online ? (
          <p>
            You enter them in the window of Razorpay, and Party never sees them. Razorpay gets your name and your email
            address from us and asks for your mobile number. We keep the number of the payment, the amount and the day.
          </p>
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
        question: 'What does the provider do with it?',
        answer: (
          <p>
            Its own rules decide how long it keeps texts and whether it learns from them. Do not send anything that must
            stay secret.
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
            Not unless you turn it on. It hears what the computer plays, so it hears the others and not you. Muting
            yourself in the call does not change that; use Pause or Stop in the bar.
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
        answer: email ? (
          <p>
            Write to{' '}
            <a href={`mailto:${email}`} className="link wrap-anywhere">
              {email}
            </a>
            . If you have forgotten your password, write from the address of your account, and we set a new one.
          </p>
        ) : (
          <p>There is no address for questions yet. It will be shown here.</p>
        ),
      },
    ],
  },
]

import { MailTo, To } from '@/components/links'
import { usePage } from '@/lib/use-page'
import type { PublicSite } from '../site/api'
import { Owner, ownerOf } from './owner'
import { Cases, ReadingPage, Text, type Reading } from './reading-page'

export function Component() {
  usePage('Terms', 'What you agree to when you use Party: accounts, answers, plans, and what is not allowed.')
  return <ReadingPage question="What do I agree to?" read={read} changed="24 December 2026" numbered />
}

const read = (site: PublicSite): Reading => ({
  lead: 'Use Party honestly, check what it answers, and keep your account to yourself.',
  rest: 'You pay for a plan once, and it ends by itself. You can delete your account at any time.',
  parts: [
    {
      id: 'who',
      title: 'Who is this between?',
      content: (
        <Text>
          <p>
            Between you and {ownerOf(site)}. "We" on this page means them. The terms are for this website, the browser
            extension and the Windows app, and you accept them when you make an account.
          </p>
          <Owner site={site} />
        </Text>
      ),
    },
    {
      id: 'account',
      title: 'Who can have an account?',
      content: (
        <Text>
          <p>
            Everybody who is 18 or older. An account is for one person. Use an email address that is yours, and keep the
            password to yourself. If somebody else gets into your account, change the password and tell us.
          </p>
        </Text>
      ),
    },
    {
      id: 'answers',
      title: 'What may I do with the answers?',
      content: (
        <Text>
          <p>
            Whatever the law allows. We claim no rights in them, and none in what you send. You let us store it and pass
            it on to the AI company, only so that Party can answer you. Others can get the same answer as you.
          </p>
        </Text>
      ),
    },
    {
      id: 'not-allowed',
      title: 'What may I not do?',
      content: (
        <Text>
          <Cases>
            <li>Use Party in an exam, a test or an interview that does not allow help.</li>
            <li>Listen to a call without telling the others, where the law or a rule says that they must agree.</li>
            <li>Send what you may not pass on, such as secrets of your company or private facts about other people.</li>
            <li>Break the law with it, or harm somebody.</li>
            <li>Share or sell your account, or get around its limits, for example with several free accounts.</li>
            <li>Attack Party, overload it, or try to reach what belongs to others.</li>
          </Cases>
        </Text>
      ),
    },
    {
      id: 'mistakes',
      title: 'Can I rely on the answers?',
      content: (
        <Text>
          <p>
            Not without checking them. An AI model writes them, and it can be wrong and sound sure of itself. Party also
            mishears words in calls. It does not replace a doctor, a lawyer or somebody who knows about money. What you
            do with an answer is your decision.
          </p>
        </Text>
      ),
    },
    {
      id: 'plans',
      title: 'What do I pay?',
      content: (
        <Text>
          <p>
            The price on the page with the <To to="/pricing">prices</To>, in rupees. Nothing is added to it. The plan
            starts when your payment has arrived, runs for its number of days and then ends. It does not renew by
            itself.
          </p>
          <p>
            What is in your plan stays the same until it ends, even when we change the plans or the prices. What you do
            not use is not carried over.
          </p>
          <p>
            The same plan bought again starts after the running one. Another plan for the same product takes the place
            of the running one at once, and what was left of that is not paid back.
          </p>
        </Text>
      ),
    },
    {
      id: 'money-back',
      title: 'Can I get my money back?',
      content: (
        <Text>
          <p>
            In some cases. The page <To to="/refunds">Refunds</To> says when, and it is a part of these terms.
          </p>
        </Text>
      ),
    },
    {
      id: 'working',
      title: 'Does it always work?',
      content: (
        <Text>
          <p>
            We cannot promise that. The AI companies, the network or our server can fail, and sometimes we stop Party
            for a while to repair or improve it. An answer that failed does not count as used.
          </p>
        </Text>
      ),
    },
    {
      id: 'end',
      title: 'How does it end?',
      content: (
        <Text>
          <p>
            You can delete your account at any time in its <To to="/account/settings#leave">settings</To>. A plan that
            is still running ends with it and is not paid back.
          </p>
          <p>
            We can close an account that breaks these terms, and we say why. If we close it for another reason, or stop
            Party for good, you get back the part of your plan that you could not use.
          </p>
        </Text>
      ),
    },
    {
      id: 'damage',
      title: 'What does Party pay if something goes wrong?',
      content: (
        <Text>
          <p>
            We pay for damage that we cause on purpose or by gross carelessness, and wherever the law says that we must.
            For anything else we pay at most what you paid us in the twelve months before. We do not pay for the results
            of an answer that nobody checked.
          </p>
        </Text>
      ),
    },
    {
      id: 'law',
      title: 'Which law applies?',
      content: (
        <Text>
          <p>
            The law of India. What it gives you as a customer stays yours, whatever is written here. If one sentence of
            these terms is not valid, the others still are.
          </p>
        </Text>
      ),
    },
    {
      id: 'changes',
      title: 'Can this text change?',
      content: (
        <Text>
          <p>
            Yes. The new text is then on this page, with its date. A plan that is already running goes on under the
            terms you bought it with.
          </p>
        </Text>
      ),
    },
    {
      id: 'questions',
      title: 'Whom can I ask?',
      content: (
        <Text>
          <p>
            {site.support_email ? (
              <>
                Write to <MailTo email={site.support_email} />.{' '}
              </>
            ) : (
              'There is no address for questions yet. '
            )}
            The page <To to="/contact">Contact</To> also says who takes complaints.
          </p>
        </Text>
      ),
    },
  ],
})

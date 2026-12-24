import { useEffect } from 'react'
import { Navigate, useLocation } from 'react-router'
import { To } from '@/components/links'
import { Named } from '@/components/named'
import { endSession } from '@/lib/session'
import { usePage } from '@/lib/use-page'
import { Cases, ReadingPage, Text, type Reading } from './reading-page'

/** The last page for somebody who left. Nobody else has a reason to see it. */
export function Component() {
  const isDeleted = (useLocation().state as { isDeleted?: boolean } | null)?.isDeleted === true
  usePage('Account deleted', 'Your Party account is deleted.', { unlisted: true })
  useEffect(() => {
    if (isDeleted) endSession()
  }, [isDeleted])
  return isDeleted ? <ReadingPage question="Is my account gone?" read={read} /> : <Navigate to="/" replace />
}

const read = (): Reading => ({
  lead: 'Yes. Your account is deleted, with your conversations, pictures and settings.',
  rest: 'Your orders stay in our books, without your name. You are signed out here and in both programs, and you can make a new account with the same email address.',
  parts: [
    {
      id: 'stays',
      title: 'What stays, and why?',
      content: (
        <Text>
          <p>
            Your orders and how much you used, for our books. Your name is no longer with them. Copies of our database
            hold the old state until newer ones take their place. All of it is under{' '}
            <To to="/privacy#kept">What do you keep, and how long?</To>
          </p>
        </Text>
      ),
    },
    {
      id: 'programs',
      title: 'How do I remove the programs?',
      content: (
        <Text>
          <Cases>
            <li>
              The extension: open the menu of the browser, then <Named>Extensions</Named>, then{' '}
              <Named>Manage extensions</Named>. Press <Named>Remove</Named>.
            </li>
            <li>
              The Windows app: open the settings of Windows, then <Named>Apps</Named>, then{' '}
              <Named>Installed apps</Named>. Uninstall Party.
            </li>
          </Cases>
        </Text>
      ),
    },
  ],
})

import { createSession } from '@quickassist/ui/lib/session'
import { queryClient } from './query-client'

export type { CurrentUser, SessionState } from '@quickassist/ui/lib/session'

/** The website has cookies of its own, so an administrator can be signed in here and in the admin panel. */
export const {
  api,
  authorizedFetch,
  endSession,
  register,
  resetSession,
  restoreSession,
  signIn,
  signOut,
  updateCurrentUser,
  useCurrentUser,
  useSession,
} = createSession({ client: 'website', csrfCookie: 'qa_site_csrf', queryClient })

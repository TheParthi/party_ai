import { createSession } from '@quickassist/ui/lib/session'
import { queryClient } from './query-client'
import { applyTheme } from './theme'

export type { CurrentUser, SessionState } from '@quickassist/ui/lib/session'

export const {
  api,
  authorizedFetch,
  getAccessToken,
  getSession,
  refreshSession,
  resetSession,
  restoreSession,
  signIn,
  signOut,
  updateCurrentUser,
  useCurrentUser,
  useSession,
} = createSession({
  client: 'web',
  csrfCookie: 'qa_csrf',
  queryClient,
  onUser: (user) => applyTheme(user.theme),
})

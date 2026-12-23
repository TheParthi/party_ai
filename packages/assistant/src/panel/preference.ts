import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/api/client'
import type { Theme } from '@/api/theme'
import { updateCurrentUser, useCurrentUser, type CurrentUser } from '@/api/session'

export type Preferences = CurrentUser['preferences']

/** Saves one preference of the account, so it is the same on every computer. */
export function usePreference() {
  const user = useCurrentUser()
  return useMutation({
    mutationFn: (preferences: Partial<Preferences>) => api.patch<CurrentUser>('/auth/me', { preferences }),
    onMutate: async (change) => {
      await updateCurrentUser({ ...user, preferences: { ...user.preferences, ...change } })
      return user
    },
    onSuccess: updateCurrentUser,
    onError: (_error, _change, before) => {
      if (before) void updateCurrentUser(before)
      toast.error('This could not be saved. Try again.')
    },
  })
}

export function useTheme() {
  const user = useCurrentUser()
  const change = useMutation({
    mutationFn: (theme: Theme) => api.patch<CurrentUser>('/auth/me', { theme }),
    onMutate: async (theme) => {
      await updateCurrentUser({ ...user, theme })
      return user
    },
    onSuccess: updateCurrentUser,
    onError: (_error, _theme, before) => {
      if (before) void updateCurrentUser(before)
      toast.error('The theme could not be saved. Try again.')
    },
  })
  return { theme: user.theme, choose: (theme: Theme) => change.mutate(theme) }
}

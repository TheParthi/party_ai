import { useMutation } from '@tanstack/react-query'
import { Monitor, Moon, Sun } from 'lucide-react'
import { toast } from 'sonner'
import type { RadioCardOption } from '@/components/ui/radio-cards'
import { api } from '@/lib/api'
import { updateCurrentUser, useCurrentUser, type CurrentUser } from '@/lib/session'
import type { Theme } from '@/lib/theme'

export const THEMES: RadioCardOption<Theme>[] = [
  { value: 'SYSTEM', label: 'Same as device', icon: Monitor },
  { value: 'LIGHT', label: 'Light', icon: Sun },
  { value: 'DARK', label: 'Dark', icon: Moon },
]

/** Changes the look at once and saves it to the account. Goes back if saving fails. */
export function useChangeTheme() {
  const user = useCurrentUser()
  return useMutation({
    mutationFn: (theme: Theme) => api.patch<CurrentUser>('/auth/me', { theme }),
    onMutate: (theme) => {
      updateCurrentUser({ ...user, theme })
      return user
    },
    onSuccess: updateCurrentUser,
    // By now `user` already has the new theme, so the old one comes from `onMutate`.
    onError: (_error, _theme, before) => {
      if (before) updateCurrentUser(before)
      toast.error('The theme could not be saved. Try again.')
    },
  })
}

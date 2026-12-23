import { useState, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@ui/button'
import { ConfirmDialog } from '@ui/confirm-dialog'
import { Field } from '@ui/field'
import { RadioCards, type RadioCardOption } from '@ui/radio-cards'
import { Select } from '@ui/select'
import { Switch } from '@ui/switch'
import { api } from '@/api/client'
import { signOut, updateCurrentUser, useCurrentUser, type CurrentUser } from '@/api/session'
import type { Theme } from '@/api/theme'
import { Keys, useShortcuts, type Command } from '@/shared/shortcuts'
import { chat } from '../chat'
import { ViewPage } from '../header'
import { CONVERSATIONS, queryClient, useConfig } from '../query'
import { SelectionButtonSites } from './selection-button-sites'
import { ServerAddress } from './server-address'

export default function SettingsView() {
  return (
    <ViewPage title="Settings">
      <Part title="Account">
        <Account />
      </Part>
      <Part title="Answers">
        <Answers />
      </Part>
      <Part title="Pictures">
        <Pictures />
      </Part>
      <Part title="Appearance">
        <Appearance />
      </Part>
      <Part title="Button on selected text">
        <SelectionButtonSites />
      </Part>
      <Part title="Shortcuts">
        <Shortcuts />
      </Part>
      <Part title="Server">
        <ServerAddress hint="Chrome will ask for your permission to contact it. You are then signed out here." />
      </Part>
      <Part title="Privacy">
        <Privacy />
      </Part>
    </ViewPage>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 border-t py-5 first:border-0 first:pt-0">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  )
}

function Account() {
  const user = useCurrentUser()
  const leaving = useMutation({ mutationFn: signOut, onError: (error) => toast.error(error.message) })
  return (
    <div className="flex items-center gap-3 text-sm">
      <p className="min-w-0 flex-1 wrap-anywhere">
        <span className="block font-medium">{user.full_name}</span>
        <span className="block text-muted">{user.email}</span>
      </p>
      <Button size="sm" pending={leaving.isPending} onClick={() => leaving.mutate()}>
        Sign out
      </Button>
    </div>
  )
}

type Preferences = CurrentUser['preferences']

const STYLES: RadioCardOption<Preferences['response_style']>[] = [
  { value: 'CONCISE', label: 'Concise', description: 'The answer, and little else' },
  { value: 'BALANCED', label: 'Balanced', description: 'Explanation and examples where they help' },
  { value: 'DETAILED', label: 'Detailed', description: 'Thorough, under headings' },
]
const LANGUAGES = (
  'Arabic Bengali Chinese Dutch English French German Gujarati Hindi Indonesian Italian Japanese Kannada Korean ' +
  'Malayalam Marathi Polish Portuguese Punjabi Russian Spanish Tamil Telugu Turkish Ukrainian Urdu Vietnamese'
).split(' ')

/** Saves one preference of the account, so it is the same on every computer. */
function usePreference() {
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

function Answers() {
  const { preferences } = useCurrentUser()
  const change = usePreference()
  return (
    <>
      <RadioCards
        label="Length of answers"
        value={preferences.response_style}
        onValueChange={(response_style) => change.mutate({ response_style })}
        options={STYLES}
      />
      <Field label="Translate into">
        {(control) => (
          <Select
            {...control}
            value={preferences.target_language}
            onValueChange={(target_language) => target_language && change.mutate({ target_language })}
            options={LANGUAGES.map((name) => ({ value: name, label: name }))}
          />
        )}
      </Field>
    </>
  )
}

function Pictures() {
  const { preferences } = useCurrentUser()
  const change = usePreference()
  const days = useConfig().data?.image_retention_days ?? 7
  const [asking, setAsking] = useState(false)
  async function deleteAll() {
    await chat.deleteImage()
    queryClient.removeQueries({ queryKey: ['image'] })
    toast.success('All kept pictures deleted')
  }
  return (
    <>
      <div className="flex items-start gap-4 text-sm">
        <label htmlFor="keep-pictures" className="min-w-0 flex-1">
          <span className="block font-medium">Keep pictures with conversations</span>
          <span className="block text-muted">
            {`Your server keeps the pictures you send for ${days === 1 ? 'one day' : `${days} days`}, so that you see them when you open a conversation again. When this is off, they are gone after the answer.`}
          </span>
        </label>
        <Switch id="keep-pictures" checked={preferences.keep_images} onCheckedChange={(keep_images) => change.mutate({ keep_images })} />
      </div>
      <Button size="sm" variant="danger-outline" onClick={() => setAsking(true)}>
        Delete all kept pictures
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Delete all kept pictures?"
        description="They are removed from your server. Your conversations stay. This cannot be undone."
        confirmLabel="Delete all"
        onConfirm={deleteAll}
      />
    </>
  )
}

const THEMES: RadioCardOption<Theme>[] = [
  { value: 'SYSTEM', label: 'Same as device' },
  { value: 'LIGHT', label: 'Light' },
  { value: 'DARK', label: 'Dark' },
]

function Appearance() {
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
  return <RadioCards label="Appearance" value={user.theme} onValueChange={(theme) => change.mutate(theme)} options={THEMES} />
}

const COMMANDS: { command: Command; label: string }[] = [
  { command: 'open-assistant', label: 'Open the assistant' },
  { command: 'ask-selection', label: 'Ask about the selected text' },
  { command: 'capture-region', label: 'Capture part of the page' },
  { command: 'open-coding', label: 'Open Code' },
]

function Shortcuts() {
  const keys = useShortcuts()
  const missing = COMMANDS.some(({ command }) => keys[command] === '')
  return (
    <>
      <dl className="text-sm">
        {COMMANDS.map(({ command, label }) => (
          <Shortcut key={command} label={label}>
            {keys[command] ? <Keys>{keys[command]}</Keys> : keys[command] === '' ? 'Not set' : null}
          </Shortcut>
        ))}
        <Shortcut label="New line in a question">
          <Keys>Shift+Enter</Keys>
        </Shortcut>
      </dl>
      {missing && (
        <p className="text-sm text-muted">A shortcut stays unset when another extension already uses its keys. Choose others in Chrome.</p>
      )}
      <Button size="sm" onClick={() => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}>
        Open Chrome's shortcut settings
      </Button>
    </>
  )
}

function Shortcut({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b py-2 last:border-0">
      <dt>{label}</dt>
      <dd className="shrink-0 text-muted">{children}</dd>
    </div>
  )
}

function Privacy() {
  const [asking, setAsking] = useState(false)
  async function removeAll() {
    await api.delete('/conversations')
    chat.startNew()
    toast.success('All conversations deleted')
    void queryClient.invalidateQueries({ queryKey: CONVERSATIONS })
  }
  return (
    <>
      <ul className="list-disc space-y-1.5 pl-5 text-sm marker:text-muted">
        <li>Nothing leaves a page until you press a button or a shortcut that sends it. Before a whole page is sent, you can read what will be sent.</li>
        <li>A picture of the page is taken only after you choose an area and confirm it. You see it here before you send it.</li>
        <li>Your questions and the answers are stored on your server. The server passes them to its AI provider to answer.</li>
        <li>Your password and the provider's keys are never stored in this extension.</li>
      </ul>
      <Button size="sm" variant="danger-outline" onClick={() => setAsking(true)}>
        Delete all conversations
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Delete all conversations?"
        description="All your questions and answers are removed from your server. This cannot be undone."
        confirmLabel="Delete all"
        onConfirm={removeAll}
      />
    </>
  )
}

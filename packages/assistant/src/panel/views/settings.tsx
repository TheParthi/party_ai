import { useState, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { platform } from '@platform'
import { Button } from '@ui/button'
import { ConfirmDialog } from '@ui/confirm-dialog'
import { Field } from '@ui/field'
import { RadioCards, type RadioCardOption } from '@ui/radio-cards'
import { Select } from '@ui/select'
import { Switch } from '@ui/switch'
import { api } from '@/api/client'
import { signOut, updateCurrentUser, useCurrentUser, type CurrentUser } from '@/api/session'
import type { Theme } from '@/api/theme'
import { CODE_ORDERS, CODE_STYLES, LENGTHS, LEVELS } from '@/shared/preferences'
import { chat } from '../chat'
import { ViewPage } from '../header'
import { usePreference } from '../preference'
import { CONVERSATIONS, queryClient, useConfig } from '../query'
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
      <Part title="Code">
        <Code />
      </Part>
      <Part title="Pictures">
        <Pictures />
      </Part>
      <Part title="Appearance">
        <Appearance />
      </Part>
      {platform.settings.map(({ title, Component }) => (
        <Part key={title} title={title}>
          <Component />
        </Part>
      ))}
      <Part title="Server">
        <ServerAddress hint={`${platform.words.serverHint} You are then signed out here.`.trim()} />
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

const LANGUAGES = (
  'Arabic Bengali Chinese Dutch English French German Gujarati Hindi Indonesian Italian Japanese Kannada Korean ' +
  'Malayalam Marathi Polish Portuguese Punjabi Russian Spanish Tamil Telugu Turkish Ukrainian Urdu Vietnamese'
).split(' ')

function Answers() {
  const { preferences } = useCurrentUser()
  const change = usePreference()
  return (
    <>
      <RadioCards
        label="Length of answers"
        value={preferences.response_style}
        onValueChange={(response_style) => change.mutate({ response_style })}
        options={[...LENGTHS]}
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

/** The same choices as above the field in Code, and the ones that change rarely. */
function Code() {
  const { preferences } = useCurrentUser()
  const change = usePreference()
  const languages = useConfig().data?.coding_languages ?? []
  const { programming_language, code_level, code_style, code_order } = preferences
  return (
    <>
      <Field label="Programming language">
        {(control) => (
          <Select
            {...control}
            value={languages.find((name) => name === programming_language) ?? languages[0] ?? ''}
            onValueChange={(name) => change.mutate({ programming_language: name || null })}
            options={languages.map((name) => ({ value: name, label: name }))}
          />
        )}
      </Field>
      <div className="flex items-start gap-4 text-sm">
        <label htmlFor="detect-language" className="min-w-0 flex-1">
          <span className="block font-medium">Follow the problem</span>
          <span className="block text-muted">When a problem names a language or shows code in one, the answer uses that language.</span>
        </label>
        <Switch
          id="detect-language"
          checked={preferences.detect_programming_language}
          onCheckedChange={(detect_programming_language) => change.mutate({ detect_programming_language })}
        />
      </div>
      <Field label="Explained for">
        {(control) => (
          <Select {...control} value={code_level ?? ''} onValueChange={(level) => change.mutate({ code_level: level || null })} options={LEVELS} emptyLabel="Any level" />
        )}
      </Field>
      <Field label="Order">
        {(control) => (
          <Select
            {...control}
            value={code_order ?? ''}
            onValueChange={(order) => change.mutate({ code_order: order || null })}
            options={CODE_ORDERS}
            emptyLabel="What suits the problem"
          />
        )}
      </Field>
      <Field label="Style of the code">
        {(control) => (
          <Select
            {...control}
            value={code_style ?? ''}
            onValueChange={(style) => change.mutate({ code_style: style || null })}
            options={CODE_STYLES}
            emptyLabel="What is usual for the language"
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
        {platform.words.privacy.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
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

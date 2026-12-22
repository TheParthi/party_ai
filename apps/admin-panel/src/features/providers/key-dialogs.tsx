import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { ExternalLink } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { Field, FormError } from '@/components/ui/field'
import { PasswordInput } from '@/components/ui/input'
import { RadioCards } from '@/components/ui/radio-cards'
import { showServerErrors } from '@/lib/forms'
import { useProviderTypes, useRevokeKey, useSaveKey, type KeyMode, type Provider } from './api'
import { FAILURES } from './labels'

type Props = { provider: Provider; open: boolean; onOpenChange: (open: boolean) => void }

/** Adds the first key, or replaces the current one. The key is sent once and never shown again. */
export function KeyDialog({ provider, open, onOpenChange }: Props) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={provider.credential ? `Replace the API key of ${provider.name}` : `Add an API key to ${provider.name}`}
      description="It is encrypted on the server. After saving, only its last four characters are shown."
    >
      <KeyForm provider={provider} onDone={() => onOpenChange(false)} />
    </Dialog>
  )
}

const schema = z.object({
  api_key: z
    .string()
    .trim()
    .min(8, 'An API key has at least 8 characters.')
    .max(512, 'An API key has at most 512 characters.')
    .regex(/^[\x21-\x7e]+$/, 'An API key has no spaces or special characters. Copy it again.'),
})

function KeyForm({ provider, onDone }: { provider: Provider; onDone: () => void }) {
  const save = useSaveKey(provider.id)
  const type = useProviderTypes().data?.find((entry) => entry.type === provider.provider_type)
  const [mode, setMode] = useState<KeyMode>(provider.credential ? 'switch' : 'add')
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { api_key: '' } })
  const { errors, isSubmitting } = form.formState

  const submit = form.handleSubmit(async ({ api_key }) => {
    try {
      const test = await save.mutateAsync({ mode, key: api_key })
      if (test.ok) {
        toast.success(provider.credential ? 'Key replaced. It works.' : 'Key saved. The connection works.')
        onDone()
      } else if (mode === 'switch') {
        // Nothing changed, so stay here for another try.
        const advice = test.error_category ? FAILURES[test.error_category].label : 'It did not work'
        form.setError('api_key', { message: `${advice}. The current key stays in use.` }, { shouldFocus: true })
      } else {
        toast.error('Key saved, but the test failed', { description: test.message })
        onDone()
      }
    } catch (error) {
      showServerErrors(form, error, { invalid_key_format: 'api_key' })
    }
  })

  return (
    <form onSubmit={submit} noValidate autoComplete="off" className="space-y-5">
      <Field
        label="API key"
        error={errors.api_key?.message}
        hint={
          type?.key_page_url && (
            <>
              {type.setup_hint}{' '}
              <a
                href={type.key_page_url}
                target="_blank"
                rel="noreferrer"
                className="touch-link inline-flex items-baseline gap-1 text-ink underline underline-offset-2"
              >
                Open the key page
                <ExternalLink aria-hidden className="size-3.5 self-center" />
                <span className="sr-only">(new tab)</span>
              </a>
            </>
          )
        }
      >
        {(control) => (
          <PasswordInput
            {...control}
            {...form.register('api_key')}
            what="key"
            autoComplete="off"
            data-1p-ignore
            data-lpignore="true"
          />
        )}
      </Field>
      {provider.credential && (
        <RadioCards
          label="How to replace it"
          value={mode}
          onValueChange={setMode}
          disabled={isSubmitting}
          className="sm:grid-flow-row"
          options={[
            {
              value: 'switch',
              label: 'Test first, then switch',
              description: 'The current key stays in use if the new one does not work.',
            },
            {
              value: 'replace',
              label: 'Replace at once',
              description: 'Erases the current key now and turns the provider off. For a key that may have leaked.',
            },
          ]}
        />
      )}
      <FormError message={errors.root?.message} />
      <DialogFooter>
        <Button type="submit" variant={mode === 'replace' ? 'danger' : 'primary'} pending={isSubmitting}>
          {mode === 'add' ? 'Save and test' : mode === 'switch' ? 'Test and switch' : 'Replace key'}
        </Button>
        <Button onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
      </DialogFooter>
    </form>
  )
}

export function RevokeKeyDialog({ provider, open, onOpenChange }: Props) {
  const revoke = useRevokeKey(provider.id)
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Revoke the API key of ${provider.name}?`}
      description={
        <div className="space-y-2">
          <p>
            The key {provider.credential?.masked_hint} is erased from this system and the provider is turned off. This
            cannot be undone.
          </p>
          <p>The key itself keeps working elsewhere until you also delete it on the provider’s own website.</p>
        </div>
      }
      confirmLabel="Revoke key"
      onConfirm={async () => {
        await revoke.mutateAsync(undefined)
        toast.success('Key revoked')
      }}
    />
  )
}

import { useState, type FormEvent } from 'react'
import { Button } from '@ui/button'
import { Field } from '@ui/field'
import { Input } from '@ui/input'
import { changeBackend, getBackendUrl } from '@/api/session'

/** The server in use, and a way to use another one. */
export function ServerAddress({ hint }: { hint?: string }) {
  const [editing, setEditing] = useState(false)
  const [problem, setProblem] = useState<string>()
  const [pending, setPending] = useState(false)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const address = new FormData(event.currentTarget).get('address') as string
    setPending(true)
    setProblem(undefined)
    try {
      // First of all, while a browser still counts this as the user's click.
      await changeBackend(address)
      setEditing(false)
    } catch (error) {
      setProblem((error as Error).message)
    } finally {
      setPending(false)
    }
  }

  if (!editing) {
    return (
      <div className="flex items-center gap-3 text-sm">
        <p className="min-w-0 flex-1 wrap-anywhere">
          <span className="block text-xs text-muted">QuickAssist talks to</span>
          {getBackendUrl().replace(/^https:\/\//, '')}
        </p>
        <Button size="sm" onClick={() => setEditing(true)} aria-label="Change the server">
          Change
        </Button>
      </div>
    )
  }
  return (
    <form onSubmit={save} noValidate className="space-y-3">
      <Field label="Server address" hint={hint} error={problem}>
        {(control) => (
          <Input {...control} name="address" type="url" defaultValue={getBackendUrl()} spellCheck={false} autoFocus onFocus={(event) => event.target.select()} />
        )}
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" pending={pending}>
          Use this server
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => {
            setEditing(false)
            setProblem(undefined)
          }}
        >
          Cancel
        </Button>
      </div>
    </form>
  )
}

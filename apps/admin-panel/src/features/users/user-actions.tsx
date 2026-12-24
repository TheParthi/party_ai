import { useState } from 'react'
import { toast } from 'sonner'
import type { Schema } from '@quickassist/shared-types'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { FormError } from '@/components/ui/field'
import { RadioCards } from '@/components/ui/radio-cards'
import { countOf } from '@/lib/format'
import { useChangeRole, useRevokeSessions, useSetUserActive, type UserDetail } from './api'
import { ROLE_LABELS, ROLE_OPTIONS } from './labels'
import { SetPasswordForm } from './set-password-form'

type OpenDialog = 'role' | 'password' | 'sessions' | 'status' | null

export function UserActions({ user, canChangeRole }: { user: UserDetail; canChangeRole: boolean }) {
  const [open, setOpen] = useState<OpenDialog>(null)
  const setActive = useSetUserActive(user.id)
  const revoke = useRevokeSessions(user.id)
  const isActive = user.status === 'ACTIVE'
  const close = (stay: boolean) => !stay && setOpen(null)

  return (
    <>
      {canChangeRole && <Button onClick={() => setOpen('role')}>Change role</Button>}
      <Button onClick={() => setOpen('password')}>New password</Button>
      {user.active_sessions.length > 0 && <Button onClick={() => setOpen('sessions')}>Sign out everywhere</Button>}
      {isActive ? (
        <Button variant="danger-outline" onClick={() => setOpen('status')}>
          Deactivate
        </Button>
      ) : (
        <Button variant="primary" onClick={() => setOpen('status')}>
          Activate
        </Button>
      )}

      <Dialog open={open === 'role'} onOpenChange={close} title={`Change the role of ${user.full_name}`}>
        <ChangeRoleForm user={user} onDone={() => setOpen(null)} />
      </Dialog>
      <Dialog open={open === 'password'} onOpenChange={close} title={`Set a new password for ${user.full_name}`}>
        <SetPasswordForm user={user} onDone={() => setOpen(null)} />
      </Dialog>
      <ConfirmDialog
        open={open === 'sessions'}
        onOpenChange={close}
        title={`Sign ${user.full_name} out everywhere?`}
        description={`This ends ${countOf(user.active_sessions.length, 'session')}. They can sign in again with their password.`}
        confirmLabel="Sign out everywhere"
        onConfirm={async () => {
          const { revoked } = await revoke.mutateAsync(undefined)
          toast.success(`Ended ${countOf(revoked, 'session')}`)
        }}
      />
      <ConfirmDialog
        open={open === 'status'}
        onOpenChange={close}
        tone={isActive ? 'danger' : 'default'}
        title={`${isActive ? 'Deactivate' : 'Activate'} ${user.full_name}?`}
        description={
          isActive
            ? 'They are signed out everywhere and cannot sign in again until you activate the account. Nothing is deleted.'
            : 'They can sign in again with the password they had before.'
        }
        confirmLabel={isActive ? 'Deactivate' : 'Activate'}
        onConfirm={async () => {
          await setActive.mutateAsync(!isActive)
          toast.success(`${isActive ? 'Deactivated' : 'Activated'} ${user.full_name}`)
        }}
      />
    </>
  )
}

function ChangeRoleForm({ user, onDone }: { user: UserDetail; onDone: () => void }) {
  const [role, setRole] = useState<Schema<'RoleName'>>(user.role)
  const change = useChangeRole(user.id)

  async function submit() {
    await change.mutateAsync(role)
    toast.success(`${user.full_name} is now ${role === 'USER' ? 'a user' : `a${role === 'ADMIN' ? 'n' : ''} ${ROLE_LABELS[role].toLowerCase()}`}`)
    onDone()
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault()
        // The message is shown from change.error.
        submit().catch(() => undefined)
      }}
    >
      <RadioCards
        label="Role"
        value={role}
        onValueChange={setRole}
        options={ROLE_OPTIONS}
        disabled={change.isPending}
        className="sm:grid-flow-row"
      />
      <FormError message={change.error?.message} />
      <DialogFooter>
        <Button type="submit" variant="primary" pending={change.isPending} disabled={role === user.role}>
          Change role
        </Button>
        <Button onClick={onDone} disabled={change.isPending}>
          Cancel
        </Button>
      </DialogFooter>
    </form>
  )
}

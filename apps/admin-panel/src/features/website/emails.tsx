import { RotateCw } from 'lucide-react'
import type { Schema } from '@quickassist/shared-types'
import { StatusNote } from '@/components/status-note'
import { Button } from '@/components/ui/button'
import { LoadingNote, Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/ui/states'
import type { StatusTone } from '@/components/ui/status-badge'
import { useMailStatus } from './api'

const FILE = 'in the file .env on the server'

function describe({ is_set_up, sender, problem }: Schema<'MailStatus'>): {
  tone: StatusTone
  title: string
  text: string
} {
  if (!is_set_up)
    return {
      tone: 'neutral',
      title: 'Not set up',
      text: `Somebody who has forgotten their password has to write to you, and you set a new one under Users. To let Party send the link by itself, enter MAIL_HOST, MAIL_USER, MAIL_PASSWORD and MAIL_FROM of your email service ${FILE}, and restart the server.`,
    }
  if (problem === 'REFUSED')
    return {
      tone: 'danger',
      title: 'The mail server refuses Party',
      text: `Nobody gets a link. Check MAIL_USER and MAIL_PASSWORD ${FILE}, and restart it after a change. Some services want a password that was made for programs.`,
    }
  if (problem === 'NOT_REACHED')
    return {
      tone: 'warning',
      title: 'The mail server does not answer',
      text: `Nobody gets a link. Check MAIL_HOST and MAIL_PORT ${FILE}, and restart it after a change. If they are right, this is often over after some minutes.`,
    }
  return { tone: 'success', title: 'Ready', text: `The mail server takes the password. Links come from ${sender}.` }
}

/** Whether Party can send the link to a new password. */
export function Emails() {
  const { data, error, refetch, isFetching } = useMailStatus()
  if (error && !data) {
    return (
      <ErrorState
        title="The state of the emails could not be loaded"
        error={error}
        onRetry={() => void refetch()}
        retrying={isFetching}
        className="pt-0"
      />
    )
  }
  if (!data) {
    return (
      <div className="max-w-md space-y-3">
        <LoadingNote>Asking the mail server</LoadingNote>
        <Skeleton className="w-32" />
        <Skeleton className="h-12" />
      </div>
    )
  }
  const { tone, title, text } = describe(data)
  return (
    <div className="max-w-2xl space-y-5">
      <StatusNote tone={tone} title={title}>
        {text}
      </StatusNote>
      {data.problem && (
        <Button onClick={() => void refetch()} pending={isFetching}>
          {!isFetching && <RotateCw aria-hidden />}
          Ask the mail server again
        </Button>
      )}
    </div>
  )
}

/** Who the user is, from their resume. Words with several meanings are then meant as in their field. */
import { useRef } from 'react'
import { useMutation } from '@tanstack/react-query'
import { CircleAlert, FileText } from 'lucide-react'
import { ApiError } from '@ui/lib/http'
import { Button } from '@ui/button'
import { api } from '@/api/client'
import { updateCurrentUser, useCurrentUser, type CurrentUser } from '@/api/session'
import { toDataUrl } from '@/shared/data-url'
import { usePreference } from '../preference'
import { SavedText } from './answer-preferences'

const MAX_MEGABYTES = 5
const FILES = '.pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain'

async function read(file: File) {
  if (file.size > MAX_MEGABYTES * 1_000_000) throw new Error(`This file is too large. The limit is ${MAX_MEGABYTES} MB.`)
  const url = await toDataUrl(file).catch(() => Promise.reject(new Error('This file could not be opened. Choose it again.')))
  await updateCurrentUser(await api.post<CurrentUser>('/assistant/resume', { data: url.slice(url.indexOf(',') + 1) }))
}

export function Background({ labelClass }: { labelClass?: string }) {
  const { field, background } = useCurrentUser().preferences
  const input = useRef<HTMLInputElement>(null)
  const reading = useMutation({ mutationFn: read })
  const change = usePreference()
  const busy = reading.isPending || change.isPending
  const known = field !== '' || background !== ''
  const { error } = reading
  return (
    <div className="space-y-4">
      <p className="text-sm">With your resume, answers fit your work. For a software developer, “ACID properties” means databases, not chemistry.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={known ? 'secondary' : 'primary'} pending={reading.isPending} disabled={busy} onClick={() => input.current?.click()}>
          {!reading.isPending && <FileText aria-hidden />}
          {reading.isPending ? 'Reading your resume' : known ? 'Upload another resume' : 'Upload your resume'}
        </Button>
        {known && !reading.isPending && (
          <Button variant="ghost" pending={change.isPending} onClick={() => change.mutate({ field: '', background: '' })}>
            Clear both fields
          </Button>
        )}
        <input
          ref={input}
          type="file"
          accept={FILES}
          hidden
          aria-label="Resume file"
          onChange={(event) => {
            const [file] = event.target.files ?? []
            if (file) reading.mutate(file)
            event.target.value = ''
          }}
        />
        <span className="text-xs text-muted">PDF, Word (.docx) or text, up to {MAX_MEGABYTES} MB</span>
      </div>
      {error && (
        <p role="alert" className="flex items-start gap-2 text-sm">
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
          {error instanceof ApiError && error.status === 404 ? 'Your server is older than this program. Update it, then try again.' : error.message}
        </p>
      )}
      {/* Away while a resume is read or removed, so that they begin again with what is saved then. */}
      {!busy && (
        <div className="space-y-4">
          <SavedText name="field" label="Your field" labelClass={labelClass} max={120} rows={1} placeholder="For example: backend development with Java" />
          <SavedText name="background" label="What Party knows about you" labelClass={labelClass} max={12_000} rows={12} placeholder="Everything your resume says: experience, projects, skills, education, certificates" />
        </div>
      )}
      <p className="text-xs text-muted">
        The text of the file is sent once to your server's AI provider, without email addresses, phone numbers and links. The file itself is not
        kept. The two fields above are sent with every question.
      </p>
    </div>
  )
}

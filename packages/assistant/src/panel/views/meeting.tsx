import { useContext, useState } from 'react'
import { platform } from '@platform'
import { WideFrame, ViewPage } from '../header'
import { useMeeting } from '../meeting/store'
import { MeetingSetup } from '../meeting/setup'
import { SuggestionPane } from '../meeting/suggestion'
import { Transcript } from '../meeting/transcript'

/**
 * Before listening: what will be heard, and whether the others know. During it: the question and its suggestion stay in
 * place while the talk runs on beside or below them.
 */
export default function MeetingView() {
  const { status, lines } = useMeeting()
  const wide = useContext(WideFrame)
  const [again, setAgain] = useState(false)
  if (!platform.listener) return null
  if (status === 'off' && (again || lines.length === 0)) {
    return (
      <ViewPage title="Meeting">
        <MeetingSetup listener={platform.listener} onBack={lines.length > 0 ? () => setAgain(false) : undefined} onStart={() => setAgain(false)} />
      </ViewPage>
    )
  }
  return (
    <ViewPage title="Meeting" fixed>
      <div className={wide ? 'grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]' : 'flex min-h-0 flex-1 flex-col'}>
        {wide ? (
          <>
            <Transcript onAgain={() => setAgain(true)} />
            <SuggestionPane wide />
          </>
        ) : (
          <>
            <SuggestionPane wide={false} />
            <Transcript onAgain={() => setAgain(true)} />
          </>
        )}
      </div>
    </ViewPage>
  )
}

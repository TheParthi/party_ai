import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@ui/button'
import { Field } from '@ui/field'
import { Meter } from '@ui/meter'
import { Select } from '@ui/select'
import { ErrorState } from '@ui/states'
import { ViewPage } from '@/panel/header'
import { native } from '~/native'
import { changeSettings, useSettings } from '~/settings'

const WINDOWS_CHOICE = 'windows'

export default function SpeechView() {
  return (
    <ViewPage title="Speech">
      <Microphones />
    </ViewPage>
  )
}

function Microphones() {
  const { microphone } = useSettings()
  const list = useQuery({ queryKey: ['microphones'], queryFn: native.microphones, staleTime: 0, retry: false })
  const found = list.data ?? []
  const standard = found.find(({ isDefault }) => isDefault)
  const gone = microphone !== null && list.isSuccess && !found.some(({ id }) => id === microphone)
  return (
    <section aria-label="Microphone" className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">Microphone</h2>
        <p className="text-sm text-muted">QuickAssist listens only while you test it here or have started it yourself. Windows then shows a microphone beside the clock.</p>
      </div>
      {list.isError && (
        <ErrorState className="py-0" title="The microphones could not be listed" error={list.error} message={String(list.error)} onRetry={() => void list.refetch()} />
      )}
      {list.isSuccess && found.length === 0 && (
        <div className="space-y-2 text-sm">
          <p>No microphone is connected.</p>
          <Button size="sm" pending={list.isFetching} onClick={() => void list.refetch()}>
            Look again
          </Button>
        </div>
      )}
      {found.length > 0 && (
        <>
          <Field label="Use" hint={gone ? 'The microphone you chose is not connected. The one chosen in Windows is used meanwhile.' : undefined}>
            {(control) => (
              <Select
                {...control}
                value={gone ? WINDOWS_CHOICE : (microphone ?? WINDOWS_CHOICE)}
                onValueChange={(id) => void changeSettings({ microphone: id === WINDOWS_CHOICE ? null : id })}
                options={[
                  { value: WINDOWS_CHOICE, label: 'The one chosen in Windows', description: standard?.name },
                  ...found.map(({ id, name }) => ({ value: id, label: name })),
                ]}
              />
            )}
          </Field>
          {/* A test belongs to the microphone it was started with. */}
          <Test key={microphone} id={microphone} />
        </>
      )}
    </section>
  )
}

/** Shows how loud the microphone hears the user. The sound is neither kept nor sent. */
function Test({ id }: { id: string | null }) {
  const [level, setLevel] = useState<number | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const running = level !== null
  useEffect(() => () => void native.stopMicrophoneTest(), [])

  async function start() {
    setProblem(null)
    setLevel(0)
    try {
      await native.startMicrophoneTest(id, (next) => setLevel((now) => (now === null ? null : next)))
    } catch (error) {
      setLevel(null)
      setProblem(String(error))
    }
  }
  function stop() {
    setLevel(null)
    void native.stopMicrophoneTest()
  }

  return (
    <div className="space-y-3 text-sm">
      {running && (
        <>
          <p role="status">Say something. The bar moves when the microphone hears you.</p>
          <Meter label="Loudness" valueText={level > 0.25 ? 'Heard' : 'Quiet'} value={level} max={1} />
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
      <Button size="sm" onClick={() => (running ? stop() : void start())}>
        {running ? 'Stop the test' : 'Test the microphone'}
      </Button>
    </div>
  )
}

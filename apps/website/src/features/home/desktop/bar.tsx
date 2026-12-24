/** The bar of the Windows app. It is the control of this demo, as it is the control of the app. */
import { Keys } from '@/components/keys'
import { clock } from './call'
import type { Desktop, Mode } from './use-desktop'

const WORDS: Record<Mode, string> = {
  rest: 'Waiting for input',
  reading: 'Reading the screen',
  captured: 'Waiting for input',
  asking: 'Waiting for input',
  listening: 'Listening',
  paused: 'Paused',
  heard: 'Waiting for input',
}
const LIGHT: Partial<Record<Mode, string>> = { reading: 'busy', listening: 'live' }

export function Bar({ desktop }: { desktop: Desktop }) {
  const { mode, time } = desktop
  const live = mode === 'listening' || mode === 'paused'
  return (
    <div role="group" aria-label="Party for Windows" className="bar">
      <span className="bar-state">
        <span aria-hidden className="bar-light" data-is={LIGHT[mode]} />
        <span role="status" className={live || mode === 'reading' ? 'max-[22.5rem]:sr-only' : 'max-sm:sr-only'}>
          {WORDS[mode]}
        </span>
        {live && (
          <span aria-hidden className="w-9 font-normal tabular-nums">
            {clock(time)}
          </span>
        )}
      </span>
      {live ? (
        <>
          <Chip keys="Ctrl+3" onClick={desktop.stop} label="Stop" />
          <Chip onClick={desktop.pause} label={mode === 'paused' ? 'Go on' : 'Pause'} />
        </>
      ) : (
        <>
          <Chip keys="Ctrl+2" onClick={desktop.capture} label="Capture" />
          <Chip keys="Ctrl+3" onClick={desktop.listen} label="Listen" />
        </>
      )}
    </div>
  )
}

function Chip({ keys, label, onClick }: { keys?: string; label: string; onClick: () => void }) {
  return (
    <button type="button" className="bar-chip" onClick={onClick}>
      {keys && <Keys keys={keys} className="text-xs max-sm:hidden" />}
      {label}
    </button>
  )
}

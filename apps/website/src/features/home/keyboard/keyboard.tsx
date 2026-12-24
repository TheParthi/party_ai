/** What the extension does, shown where the keys are. They can be pressed here and on the visitor's own keyboard. */
import { useRef, useState } from 'react'
import { cn } from '@quickassist/ui/lib/utils'
import { useStageKeys } from '../stage-keys'
import { KeyExample } from './key-example'
import { KEYS, ROWS } from './content'

export function Keyboard() {
  const stage = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState('T')
  const [run, setRun] = useState(0)

  function press(key: string) {
    setActive(key)
    setRun((now) => now + 1)
  }
  useStageKeys(stage, (key) => {
    if (!(key in KEYS)) return false
    press(key)
    return true
  })

  return (
    <div ref={stage} className="mt-12 grid items-start gap-x-16 gap-y-10 md:mt-16 lg:grid-cols-[auto_minmax(0,1fr)]">
      <div role="group" aria-label="Keys of the extension, each together with Alt" className="keyboard">
        {ROWS.map((row, index) => (
          <div
            key={row}
            className="keyboard-row"
            style={{ marginLeft: `calc(var(--key) * ${[0, 0.28, 0.72][index]})` }}
          >
            {[...row].map((letter) => (
              <Letter key={letter} letter={letter} active={active === letter} onPress={press} />
            ))}
          </div>
        ))}
        <div className="keyboard-row">
          <span aria-hidden className="keyboard-key keyboard-alt">
            Alt
          </span>
          <p className="max-w-64 min-w-0 self-center pl-3 text-sm text-muted">
            Hold Alt, press a letter. You can change every one, also to keys like Ctrl and J.
          </p>
        </div>
      </div>
      <KeyExample key={run} letter={active} info={KEYS[active]!} play={run > 0} />
    </div>
  )
}

function Letter({ letter, active, onPress }: { letter: string; active: boolean; onPress: (letter: string) => void }) {
  const info = KEYS[letter]
  if (!info) {
    return (
      <span aria-hidden className="keyboard-key keyboard-off">
        {letter}
      </span>
    )
  }
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={`Alt+${letter}: ${info.name}`}
      onClick={() => onPress(letter)}
      className={cn('keyboard-key', active && 'keyboard-down')}
    >
      {letter}
    </button>
  )
}

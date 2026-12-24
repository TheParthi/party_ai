import type { SketchKind } from './content'

const LINES = [0, 1, 2, 3, 4, 5]
const WORDS: Record<SketchKind, string> = {
  panel: 'Drawing: a page with the panel of Party at its right side',
  'to-panel': 'Drawing: a selected line of a page appears in the panel at the right side',
  hidden: 'Drawing: a page with an outline where the answer was',
}

/** A page as in the logo: lines of text, and the place where Party is. */
export function Sketch({ kind }: { kind: SketchKind }) {
  const side = kind !== 'hidden'
  const width = side ? 270 : 440
  return (
    <svg viewBox="0 0 500 230" role="img" aria-label={WORDS[kind]} className="w-full rounded-[10px]">
      <rect width="500" height="230" fill="var(--paper)" />
      {kind === 'to-panel' && (
        <rect x="24" y="86" width={width + 12} height="24" rx="3" fill="var(--paper-selection)" />
      )}
      {LINES.map((line) => (
        <rect
          key={line}
          x="30"
          y={28 + line * 32}
          width={width * [1, 0.92, 0.97, 0.55, 1, 0.8][line]!}
          height="11"
          rx="5.5"
          fill={kind === 'to-panel' && line === 2 ? 'var(--paper-ink)' : 'var(--paper-rule)'}
        />
      ))}
      {side ? (
        <>
          <rect x="330" width="170" height="230" fill="var(--sheet)" />
          {kind === 'to-panel' ? (
            <>
              <rect x="346" y="22" width="138" height="44" rx="8" fill="var(--selection)" />
              <rect x="358" y="39" width="104" height="10" rx="5" fill="var(--ink)" />
              <rect x="346" y="184" width="138" height="30" rx="8" fill="none" stroke="var(--control)" />
              <rect x="358" y="191" width="2" height="16" fill="var(--signal)" />
            </>
          ) : (
            <>
              <rect x="376" y="22" width="108" height="34" rx="8" fill="var(--selection)" />
              {[74, 94, 114, 134].map((y, index) => (
                <rect
                  key={y}
                  x="346"
                  y={y}
                  width={[138, 126, 134, 70][index]}
                  height="9"
                  rx="4.5"
                  fill="var(--control)"
                />
              ))}
              <rect x="346" y="184" width="138" height="30" rx="8" fill="none" stroke="var(--control)" />
            </>
          )}
        </>
      ) : (
        <rect
          x="30"
          y="76"
          width="300"
          height="118"
          rx="12"
          fill="var(--paper)"
          stroke="var(--selection)"
          strokeWidth="2.5"
          strokeDasharray="8 7"
        />
      )}
    </svg>
  )
}

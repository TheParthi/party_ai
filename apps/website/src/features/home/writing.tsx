/** An answer that appears word by word, as the real one does. The words are written in advance. */
import { useEffect, useState } from 'react'
import { useReducedMotion } from '@/lib/use-media'

export type Block = { text: string; lang?: string } | { code: string; language: string }

const wordsOf = (block: Block) => ('code' in block ? block.code.split(/(?<=\s)/) : block.text.split(/(?<=\s)/))
const lengthOf = (blocks: Block[]) => blocks.reduce((sum, block) => sum + wordsOf(block).length, 0)

type Pace = { wait?: number; every?: number }

/** How many words are there by now. `run` starts it again when it changes. */
export function useWriting(blocks: Block[], run: unknown, { wait = 350, every = 38 }: Pace = {}) {
  const still = useReducedMotion()
  const total = lengthOf(blocks)
  const [state, setState] = useState({ run, count: 0 })
  if (state.run !== run) setState({ run, count: 0 })
  useEffect(() => {
    if (still) return
    let timer: ReturnType<typeof setInterval>
    const start = setTimeout(() => {
      timer = setInterval(() => {
        setState((now) => {
          if (now.count >= total) clearInterval(timer)
          return { ...now, count: Math.min(now.count + 1, total) }
        })
      }, every)
    }, wait)
    return () => {
      clearTimeout(start)
      clearInterval(timer)
    }
  }, [run, still, total, wait, every])
  const count = still ? total : state.count
  return { count, done: count >= total }
}

export function Written({ blocks, count, waiting }: { blocks: Block[]; count: number; waiting: string }) {
  if (count === 0) {
    return (
      <p className="flex items-center gap-2 text-muted">
        {waiting}
        <span aria-hidden className="size-2 animate-pulse rounded-full bg-signal" />
      </p>
    )
  }
  const starts = blocks.map((_, index) => lengthOf(blocks.slice(0, index)))
  return blocks.map((block, index) => {
    const shown = wordsOf(block)
      .slice(0, Math.max(0, count - starts[index]!))
      .join('')
    if (!shown) return null
    if ('code' in block) {
      return (
        <div key={index} className="overflow-hidden rounded-control bg-under">
          <p className="border-b px-3 py-1 text-xs text-muted">{block.language}</p>
          <pre className="overflow-x-auto px-3 py-2.5 font-mono text-[0.8125rem] leading-relaxed">{shown}</pre>
        </div>
      )
    }
    return (
      <p key={index} lang={block.lang}>
        {shown}
      </p>
    )
  })
}

export const plainText = (blocks: Block[]) =>
  blocks.map((block) => ('code' in block ? block.code : block.text)).join('\n')

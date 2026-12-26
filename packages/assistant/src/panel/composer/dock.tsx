import { Suspense, useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '@ui/button'
import { cn } from '@ui/lib/utils'
import { ErrorState, Notice } from '@ui/states'
import { UsageLine } from '../allowance'
import { useChat } from '../chat'
import { isBlank } from '../header'
import { MODES, modeOf, preloadModes } from '../modes/registry'
import { useConfig } from '../query'
import { stopChoosing, update, useWorkspace } from '../workspace'

/** The lower part of the panel: how to ask, and the field that goes with it. */
/** `usage` can be left out where the program shows it in a place of its own. */
export function ComposerDock({ usage = true }: { usage?: boolean }) {
  const { mode, notice } = useWorkspace()
  useEffect(() => {
    const idle = requestIdleCallback(() => void preloadModes().catch(() => undefined))
    return () => cancelIdleCallback(idle)
  }, [])
  return (
    <section aria-label="Ask" className="mx-auto w-full max-w-3xl shrink-0 px-2 pt-2 pb-2">
      <ModeTabs />
      <div
        id="mode"
        role="tabpanel"
        aria-labelledby={`mode-${mode}`}
        // The current tab continues into this sheet, so its corner is square under the outer tabs.
        className={cn(
          'max-h-[60dvh] space-y-2 overflow-y-auto rounded-control bg-sheet p-2',
          mode === MODES[0]!.id && 'rounded-tl-none',
          mode === MODES.at(-1)!.id && 'rounded-tr-none',
        )}
      >
        {notice && (
          <div role="alert" className="flex items-start gap-1 rounded-control bg-sunken py-1 pl-3 text-sm">
            <span className="min-w-0 flex-1 py-1 wrap-anywhere">{notice}</span>
            <Button size="icon" variant="ghost" className="size-8" aria-label="Dismiss" onClick={() => update({ notice: null })}>
              <X aria-hidden />
            </Button>
          </div>
        )}
        <CurrentMode />
      </div>
      {usage && <UsageLine className="mt-1" />}
    </section>
  )
}

function ModeTabs() {
  const { mode } = useWorkspace()
  const list = useRef<HTMLDivElement>(null)

  function choose(index: number) {
    const next = MODES[(index + MODES.length) % MODES.length]!
    update({ mode: next.id, notice: null })
    list.current?.querySelector<HTMLElement>(`#mode-${next.id}`)?.focus()
  }
  function keyDown(event: KeyboardEvent) {
    const current = MODES.findIndex(({ id }) => id === mode)
    const target = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: MODES.length - 1 }[event.key]
    if (target === undefined) return
    event.preventDefault()
    choose(target)
  }

  return (
    <div ref={list} role="tablist" aria-label="Way to ask" className="grid grid-cols-4" onKeyDown={keyDown}>
      {MODES.map(({ id, label, icon: Icon }, index) => (
        <button
          key={id}
          id={`mode-${id}`}
          type="button"
          role="tab"
          aria-selected={id === mode}
          aria-controls="mode"
          tabIndex={id === mode ? 0 : -1}
          onClick={() => choose(index)}
          className="flex h-9 min-w-0 items-center justify-center gap-1.5 rounded-t-control text-sm text-muted hover:text-ink focus-visible:-outline-offset-2 aria-selected:bg-sheet aria-selected:font-semibold aria-selected:text-ink pointer-coarse:h-11"
        >
          <Icon aria-hidden className="size-4 shrink-0" />
          {label}
        </button>
      ))}
    </div>
  )
}

function CurrentMode() {
  const { mode, choosing } = useWorkspace()
  const isFirst = isBlank(useChat())
  const config = useConfig()
  const { task, missing, Component } = modeOf(mode)
  const { data } = config
  const ready = data ? data.ai_enabled && data.ready.includes(task) : config.isPending

  // There is no use in choosing an area for a mode that cannot answer.
  useEffect(() => {
    if (!ready && data && choosing !== null) stopChoosing()
  }, [ready, data, choosing])

  if (ready) {
    return (
      <Suspense fallback={<div className={cn('h-28', isFirst && 'first-question')} />}>
        <Component limit={data?.max_message_chars ?? Infinity} />
      </Suspense>
    )
  }
  const recheck = (
    <Button size="sm" pending={config.isFetching} onClick={() => void config.refetch()}>
      Check again
    </Button>
  )
  if (config.isError && !data) {
    return (
      <ErrorState
        className="px-1 py-1"
        title="The server did not answer"
        error={config.error}
        onRetry={() => void config.refetch()}
        retrying={config.isFetching}
      />
    )
  }
  if (!data) return <div className={cn('h-28', isFirst && 'first-question')} />
  if (!data.ai_enabled) {
    return (
      <Closed title="AI is switched off" action={recheck}>
        An administrator has switched it off for everyone. You can still read your conversations.
      </Closed>
    )
  }
  return (
    <Closed title={missing} action={recheck}>
      An administrator can choose a model for this in the console, under Model Routing.
    </Closed>
  )
}

function Closed({ title, action, children }: { title: string; action: ReactNode; children: ReactNode }) {
  return (
    <Notice className="px-3">
      <p className="font-medium">{title}</p>
      <p className="pb-2.5 text-muted">{children}</p>
      {action}
    </Notice>
  )
}

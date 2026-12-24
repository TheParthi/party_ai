/** The menu that takes the place of the pill. */
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { Camera, ChevronLeft, ChevronRight, CircleUserRound, CreditCard, Crop, Eye, House, Keyboard, Mic, Power, Send, Settings2, type LucideIcon } from 'lucide-react'
import { describeLeft, isUsedUp, KIND_NAMES } from '@ui/lib/allowance'
import { formatDay, formatMoney } from '@ui/lib/format'
import type { Schema } from '@quickassist/shared-types'
import { useAllowance } from '@/panel/allowance'
import { useConfig } from '@/panel/query'
import { useUsage } from '@/panel/views/usage'
import { native, type Action } from '~/native'
import { Everywhere } from '~/views/shortcuts'
import { capture, captureArea, hide, listen, send } from './actions'
import { CapsOf, useShortcutsOn } from './caps'
import { MoreSettings } from './more-settings'
import { Plans } from './plans'
import { Profile } from './profile'
import { AboutYou, SettingsTab } from './settings-tab'
import { openCard, openTab, useBar, type Page, type Tab } from './store'
import { useDrag } from './use-fit'

const TABS: { id: Tab; label: string; icon: LucideIcon; Component: () => ReactNode }[] = [
  { id: 'home', label: 'Home', icon: House, Component: Home },
  { id: 'settings', label: 'Settings', icon: Settings2, Component: SettingsTab },
  { id: 'plans', label: 'Plans', icon: CreditCard, Component: Plans },
  { id: 'profile', label: 'Profile', icon: CircleUserRound, Component: Profile },
]
const PAGES: Record<Exclude<Page, null>, { title: string; Component: () => ReactNode }> = {
  shortcuts: { title: 'All shortcuts', Component: Everywhere },
  more: { title: 'More settings', Component: MoreSettings },
  about: { title: 'About you', Component: AboutYou },
}

export function Menu() {
  const { tab, page } = useBar()
  const Tab = TABS.find(({ id }) => id === tab)!.Component
  const box = useRef<HTMLDivElement>(null)
  // The pill that was pressed is gone. Arrow keys go on from the open tab.
  useEffect(() => box.current?.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus({ preventScroll: true }), [])
  // Newer engines give a promise back, which React would take for a clean-up.
  useEffect(() => void box.current?.querySelector('[role=tabpanel]')?.scrollTo(0, 0), [tab, page])

  // As every menu: working in another program closes it. Something that is being typed stays.
  useEffect(() => {
    const leave = () => !document.activeElement?.matches('input:not([type=radio],[type=range]),textarea') && page === null && openCard(null)
    window.addEventListener('blur', leave)
    return () => window.removeEventListener('blur', leave)
  }, [page])

  return (
    <div ref={box} className="glass card w-[560px]" style={{ maxHeight: Math.min(720, (window.screen.availHeight || 800) - 24) }}>
      <Top />
      <div id="menu-page" role="tabpanel" aria-labelledby={`tab-${tab}`} className="menu-page min-h-0 overflow-y-auto px-4 py-4">
        {page ? <SubPage page={page} /> : <Tab />}
      </div>
    </div>
  )
}

function Top() {
  const { tab } = useBar()
  const list = useRef<HTMLDivElement>(null)
  function keyDown(event: KeyboardEvent) {
    const now = TABS.findIndex(({ id }) => id === tab)
    const next = { ArrowRight: now + 1, ArrowLeft: now - 1, Home: 0, End: TABS.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    const { id } = TABS[(next + TABS.length) % TABS.length]!
    openTab(id)
    list.current?.querySelector<HTMLElement>(`#tab-${id}`)?.focus()
  }
  return (
    <header className="tabs" {...useDrag()}>
      <div ref={list} role="tablist" aria-label="Menu" className="flex flex-1 gap-0.5" onKeyDown={keyDown}>
        {TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} id={`tab-${id}`} type="button" role="tab" aria-selected={id === tab} aria-controls="menu-page" tabIndex={id === tab ? 0 : -1} className="tab" onClick={() => openTab(id)}>
            <Icon aria-hidden />
            {label}
          </button>
        ))}
      </div>
      <button type="button" className="round" aria-label="Quit Party" title="Quit Party" onClick={() => void native.quit()}>
        <Power aria-hidden />
      </button>
    </header>
  )
}

function SubPage({ page }: { page: Exclude<Page, null> }) {
  const { tab } = useBar()
  const { title, Component } = PAGES[page]
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1">
        <button type="button" autoFocus className="round -ml-1.5" aria-label="Back" title="Back" onClick={() => openTab(tab)}>
          <ChevronLeft aria-hidden />
        </button>
        <h2 className="text-lg font-semibold">{title}</h2>
      </div>
      <Component />
    </div>
  )
}

function Home() {
  const on = useShortcutsOn()
  return (
    <div className="space-y-3">
      <PlanBanner />
      <div className="list">
        <Command icon={Camera} title="Take screenshot" about="Answer what is on the screen" action="capture" onClick={capture} />
        <Command icon={Crop} title="Take a part" about="Drag over the question" action="area" onClick={captureArea} />
        <Command icon={Send} title="Send to AI" about="Get an answer" action="send" onClick={send} />
        <Command icon={Mic} title="Conversation mode" about="Listen, and see what you could say" action="listen" onClick={listen} />
        <Command icon={Eye} title="Hide / show" about="Clear the screen" action="hide" onClick={() => (openCard(null), hide())} />
      </div>
      <button type="button" className="row plain" onClick={() => openTab('home', 'shortcuts')}>
        <Keyboard aria-hidden className="size-4.5 shrink-0" />
        <span className="flex-1 text-sm font-medium">All shortcuts</span>
        {!on && <span className="text-xs text-muted">Turned off</span>}
        <ChevronRight aria-hidden className="size-4" />
      </button>
    </div>
  )
}

function Command({ icon: Icon, title, about, action, onClick }: { icon: LucideIcon; title: string; about: string; action: Action; onClick: () => void }) {
  return (
    <button type="button" className="row" onClick={onClick}>
      <span className="tile">
        <Icon aria-hidden />
      </span>
      <RowText title={title}>{about}</RowText>
      <CapsOf action={action} />
    </button>
  )
}

export function RowText({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <span className="min-w-0 flex-1 leading-tight">
      <span className="block text-[15px] font-semibold">{title}</span>
      {children && <span className="mt-0.5 block text-[13px] text-muted">{children}</span>}
    </span>
  )
}

type Budget = Schema<'OwnBudget'>
/** The budget that ends first. */
const tightest = (budgets: Budget[]) => budgets.toSorted((one, other) => Number(one.remaining) - Number(other.remaining))[0]

/** What an answer depends on, in one line. The rest is under Plans. */
function usePlanLine() {
  const config = useConfig()
  const usage = useUsage()
  const plan = useAllowance().data
  if (config.isError && !config.data) return 'Your server does not answer'
  if (!config.data) return 'Looking at your plan'
  if (!config.data.ai_enabled) return 'AI is switched off for everyone'
  if (!config.data.ready.includes('GENERAL_TEXT')) return 'No AI model is set up yet'
  if (!config.data.ready.includes('IMAGE')) return 'No model for screenshots is set up'
  if (plan?.source === 'NONE') return 'You have no plan for this app yet'
  const usedUp = plan?.allowances.filter(isUsedUp).map(({ kind }) => KIND_NAMES[kind])[0]
  if (usedUp) return `${usedUp} used up`
  if (!usage.data) return usage.isError ? 'Your usage could not be read' : 'Looking at your plan'
  const budget = tightest(usage.data.budgets)
  const left = describeLeft(plan?.allowances ?? [])
  if (left && budget?.state !== 'EXHAUSTED') return `${left} left`
  if (!budget) return 'No spending limit is set for you'
  if (budget.state === 'EXHAUSTED') return `Budget used up until ${formatDay(budget.resets_at)}`
  return `${formatMoney(budget.remaining, budget.currency)} left until ${formatDay(budget.resets_at)}`
}

function PlanBanner() {
  const line = usePlanLine()
  return (
    <div className="banner">
      <span className="tile">
        <CreditCard aria-hidden />
      </span>
      <p role="status" className="min-w-0 flex-1 text-[15px] leading-tight font-semibold">
        {line}
      </p>
      <button type="button" className="off-white" onClick={() => openTab('plans')}>
        See plan
        <ChevronRight aria-hidden />
      </button>
    </div>
  )
}

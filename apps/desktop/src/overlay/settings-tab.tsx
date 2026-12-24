import { useEffect, useId, useState, type ReactNode } from 'react'
import { ChevronRight, FileUser, Keyboard, Monitor, Moon, SlidersHorizontal, Sun, type LucideIcon } from 'lucide-react'
import { Select } from '@ui/select'
import { useCurrentUser } from '@/api/session'
import type { Theme } from '@/api/theme'
import { usePreference } from '@/panel/preference'
import { useConfig } from '@/panel/query'
import { AnswerLanguage, Expected, Wishes } from '@/panel/views/answer-preferences'
import { Background } from '@/panel/views/background'
import { changeSettings, useSettings } from '~/settings'
import { RowText } from './menu'
import { showOpacity } from './opacity'
import { openTab } from './store'

export function SettingsTab() {
  const { version } = useSettings()
  const { field } = useCurrentUser().preferences
  return (
    <div className="space-y-4">
      <div className="list">
        <Way icon={FileUser} title="Your resume" about={field || 'Upload it, so that answers fit your field'} onClick={() => openTab('settings', 'about')} />
      </div>
      <Appearance />
      <Opacity />
      <div className="grid grid-cols-3 gap-2.5">
        <Named name="Language">{(id) => <AnswerLanguage id={id} />}</Named>
        <Named name="Type">{(id) => <Expected id={id} />}</Named>
        <Named name="Code">{(id) => <CodeLanguage id={id} />}</Named>
      </div>
      <Wishes label="Additional prompt" labelClass="name" rows={3} />
      <div className="list">
        <Way icon={Keyboard} title="Edit shortcuts" about="Rebind any keyboard shortcut" onClick={() => openTab('settings', 'shortcuts')} />
        <Way icon={SlidersHorizontal} title="More settings" about="Length, level, start and place of the bar" onClick={() => openTab('settings', 'more')} />
      </div>
      <p className="flex justify-between text-xs text-muted">
        <span>QuickAssist</span>
        <span>v{version}</span>
      </p>
    </div>
  )
}

export const AboutYou = () => <Background labelClass="name" />

function Way({ icon: Icon, title, about, onClick }: { icon: LucideIcon; title: string; about: string; onClick: () => void }) {
  return (
    <button type="button" className="row" onClick={onClick}>
      <span className="tile">
        <Icon aria-hidden />
      </span>
      <RowText title={title}>{about}</RowText>
      <ChevronRight aria-hidden className="size-4" />
    </button>
  )
}

export function Named({ name, children }: { name: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="name">
        {name}
      </label>
      {children(id)}
    </div>
  )
}

const THEMES: { value: Theme; label: string; icon: LucideIcon }[] = [
  { value: 'LIGHT', label: 'Light', icon: Sun },
  { value: 'DARK', label: 'Dark', icon: Moon },
  { value: 'SYSTEM', label: 'Windows', icon: Monitor },
]

function Appearance() {
  const { barTheme } = useSettings()
  return (
    <fieldset className="space-y-1.5">
      <legend className="name float-left mb-1.5">Appearance</legend>
      <div className="segments clear-both">
        {THEMES.map(({ value, label, icon: Icon }) => (
          <label key={value} title={value === 'SYSTEM' ? 'The same as Windows' : undefined}>
            <input type="radio" name="theme" className="sr-only" checked={barTheme === value} onChange={() => void changeSettings({ barTheme: value })} />
            <Icon aria-hidden />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

const SMALLEST = 80
const PAUSE_MS = 300

function Opacity() {
  const { opacity } = useSettings()
  const id = useId()
  const [value, setValue] = useState(opacity)
  useEffect(() => {
    showOpacity(value)
    if (value === opacity) return
    const timer = setTimeout(() => void changeSettings({ opacity: value }), PAUSE_MS)
    return () => clearTimeout(timer)
  }, [value, opacity])
  return (
    <div className="space-y-0.5">
      <div className="flex justify-between">
        <label htmlFor={id} className="name">
          Chat opacity
        </label>
        <span className="text-xs font-semibold tabular-nums">{value}%</span>
      </div>
      <input
        id={id}
        type="range"
        min={SMALLEST}
        max={100}
        value={value}
        aria-valuetext={`${value} percent`}
        className="slider"
        onChange={(event) => setValue(Number(event.target.value))}
      />
    </div>
  )
}

function CodeLanguage({ id }: { id: string }) {
  const { programming_language } = useCurrentUser().preferences
  const change = usePreference()
  const languages = useConfig().data?.coding_languages ?? []
  return (
    <Select
      id={id}
      value={languages.find((name) => name === programming_language) ?? languages[0] ?? ''}
      onValueChange={(name) => change.mutate({ programming_language: name || null })}
      options={languages.map((name) => ({ value: name, label: name }))}
    />
  )
}

import { useId, type ReactNode } from 'react'
import { Button } from '@ui/button'
import { RadioCards } from '@ui/radio-cards'
import { Switch } from '@ui/switch'
import { native } from '~/native'
import { changeSettings, useSettings } from '~/settings'

export function SwitchRow({ title, children, checked, onChange }: { title: string; children: ReactNode; checked: boolean; onChange: (on: boolean) => void }) {
  const id = useId()
  return (
    <div className="flex items-start gap-4 text-sm">
      <label htmlFor={id} className="min-w-0 flex-1">
        <span className="block font-medium">{title}</span>
        <span className="block text-muted">{children}</span>
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  )
}

export function StartWithWindows() {
  const { startWithWindows } = useSettings()
  return (
    <SwitchRow title="Start with Windows" checked={startWithWindows} onChange={(on) => void changeSettings({ startWithWindows: on })}>
      Opens QuickAssist when you sign in to Windows.
    </SwitchRow>
  )
}

export function PlaceOfBar() {
  return (
    <div className="flex items-center gap-4 text-sm">
      <p className="min-w-0 flex-1">
        <span className="block font-medium">Place of the bar</span>
        <span className="block text-muted">Drag it to where you want it.</span>
      </p>
      <Button size="sm" onClick={() => void native.homePanel()}>
        Back to the top
      </Button>
    </div>
  )
}

export function ThisComputer() {
  const { startMinimized, closeToTray } = useSettings()
  return (
    <div className="space-y-5">
      <StartWithWindows />
      <SwitchRow title="Start without a window" checked={startMinimized} onChange={(on) => void changeSettings({ startMinimized: on })}>
        Only the icon appears, in the notification area beside the clock. Click it to show the bar.
      </SwitchRow>
      <PlaceOfBar />
      <div className="space-y-2">
        <h3 className="text-sm font-medium">When you close the window</h3>
        <RadioCards
          label="When you close the window"
          // Not chosen yet: the close button asks.
          value={closeToTray === null ? '' : closeToTray ? 'tray' : 'quit'}
          onValueChange={(choice) => void changeSettings({ closeToTray: choice === 'tray' })}
          options={[
            { value: 'tray', label: 'Keep running', description: 'The icon stays beside the clock' },
            { value: 'quit', label: 'Quit', description: 'Nothing keeps running' },
          ]}
        />
      </div>
    </div>
  )
}

export function About() {
  return <p className="text-sm text-muted">QuickAssist AI for Windows, version {useSettings().version}</p>
}

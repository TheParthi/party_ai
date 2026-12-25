import { useCallback, useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@ui/button'
import { Switch } from '@ui/switch'
import { logError } from '@/shared/log'
import { siteName, sitePattern } from '~/shared/sites'
import { getLocal, setLocal } from '~/shared/storage'
import { activeTab } from '~/shared/tabs'

type Sites = {
  on: boolean
  hidden: string[]
  /** The site of the page beside the panel, when Chrome tells us. */
  current: string | null
  bar: boolean
}

/** On every site from installation. The user can switch it off, or keep it away from single sites. */
export function SelectionButtonSites() {
  const [sites, setSites] = useState<Sites | null>(null)

  const read = useCallback(() => {
    void Promise.all([getLocal(), activeTab().catch(() => null)]).then(
      ([{ pagesOn, hiddenSites, showBar }, tab]) => setSites({ on: pagesOn, hidden: hiddenSites, current: sitePattern(tab?.url), bar: showBar }),
      (error) => logError('sites', error),
    )
  }, [])

  useEffect(() => {
    read()
    const events = [chrome.storage.local.onChanged, chrome.tabs.onActivated, chrome.tabs.onUpdated]
    for (const event of events) event.addListener(read)
    return () => {
      for (const event of events) event.removeListener(read)
    }
  }, [read])

  if (!sites) return null
  const { on, hidden, current, bar } = sites
  const hide = (list: string[]) => void setLocal({ hiddenSites: list })

  return (
    <div className="space-y-3 text-sm">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <label htmlFor="pages-on">
          <span className="block font-medium">On every site</span>
          <span className="block text-muted">Select text on a page and press a shortcut: the answer opens under the text. Nothing is sent before that.</span>
        </label>
        <Switch id="pages-on" checked={on} onCheckedChange={(pagesOn) => void setLocal({ pagesOn })} />
      </div>
      {on ? (
        <>
          {current && !hidden.includes(current) && (
            <Button size="sm" className="max-w-full" onClick={() => hide([...hidden, current])}>
              <span className="truncate">Turn off on {siteName(current)}</span>
            </Button>
          )}
          {hidden.length > 0 && (
            <SiteList title="Turned off on these sites" action="Turn on again on" sites={hidden} onRemove={(site) => hide(hidden.filter((other) => other !== site))} />
          )}
          <div className="flex min-h-11 items-center justify-between gap-3 border-t pt-3">
            <label htmlFor="show-bar">
              <span className="block font-medium">Show a bar when I select text</span>
              <span className="block text-muted">A bar with Answer, Explain, Summarize, Code and more appears under the selected text. Without it, use your shortcuts or the right-click menu.</span>
            </label>
            <Switch id="show-bar" checked={bar} onCheckedChange={(showBar) => void setLocal({ showBar })} />
          </div>
        </>
      ) : (
        <p className="text-muted">The shortcuts and the bar stay away from every page. The right-click menu and the Party icon still answer selected text.</p>
      )}
    </div>
  )
}

function SiteList(props: { title: string; action: string; sites: string[]; onRemove: (site: string) => void }) {
  return (
    <div>
      <p className="font-medium">{props.title}</p>
      <ul>
        {props.sites.map((site) => (
          <li key={site} className="flex items-center gap-2 border-b py-0.5 last:border-0">
            <span className="min-w-0 flex-1 wrap-anywhere">{siteName(site)}</span>
            <Button size="icon" variant="ghost" className="size-9" aria-label={`${props.action} ${siteName(site)}`} onClick={() => props.onRemove(site)}>
              <X aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}

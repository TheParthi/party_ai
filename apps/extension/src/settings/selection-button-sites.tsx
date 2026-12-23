import { useCallback, useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@ui/button'
import { Switch } from '@ui/switch'
import { logError } from '@/shared/log'
import { ALL_SITES, allowedSites, siteName, sitePattern } from '~/shared/sites'
import { getLocal, setLocal } from '~/shared/storage'
import { activeTab } from '~/shared/tabs'

type Sites = {
  allowed: string[]
  hidden: string[]
  /** The site of the page beside the panel, when Chrome tells us. */
  current: string | null
  bar: boolean
}

/** Must be called straight from a click, or Chrome refuses to ask. */
export async function allow(site: string) {
  const given = await chrome.permissions.request({ origins: [site] })
  if (!given) toast('Nothing changed. Chrome was not given permission.')
}

/** Off by default. The user chooses where Chrome may add the shortcuts and the bar. */
export function SelectionButtonSites() {
  const [sites, setSites] = useState<Sites | null>(null)

  const read = useCallback(() => {
    void Promise.all([allowedSites(), getLocal(), activeTab().catch(() => null)]).then(
      ([allowed, { hiddenSites, showBar }, tab]) => setSites({ allowed, hidden: hiddenSites, current: sitePattern(tab?.url), bar: showBar }),
      (error) => logError('sites', error),
    )
  }, [])

  useEffect(() => {
    read()
    const events = [chrome.permissions.onAdded, chrome.permissions.onRemoved, chrome.storage.local.onChanged, chrome.tabs.onActivated, chrome.tabs.onUpdated]
    for (const event of events) event.addListener(read)
    return () => {
      for (const event of events) event.removeListener(read)
    }
  }, [read])

  if (!sites) return null
  const { allowed, hidden, current, bar } = sites
  const everywhere = allowed.includes(ALL_SITES)
  const hide = (list: string[]) => void setLocal({ hiddenSites: list })

  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted">
        Select text on a page and press a shortcut: the answer opens under it. Nothing is sent before that.
      </p>
      {everywhere ? (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="font-medium">On for all sites</p>
            <Button size="sm" onClick={() => void chrome.permissions.remove({ origins: allowed })}>
              Turn off
            </Button>
          </div>
          {hidden.length > 0 && (
            <SiteList title="Hidden on" action="Show it again on" sites={hidden} onRemove={(site) => hide(hidden.filter((other) => other !== site))} />
          )}
          {current && !hidden.includes(current) && (
            <Button size="sm" onClick={() => hide([...hidden, current])}>
              <span className="truncate">Hide on {siteName(current)}</span>
            </Button>
          )}
        </>
      ) : (
        <>
          {allowed.length > 0 ? (
            <SiteList title="On for" action="Turn off on" sites={allowed} onRemove={(site) => void chrome.permissions.remove({ origins: [site] })} />
          ) : (
            <p className="font-medium">Off</p>
          )}
          <div className="flex flex-wrap gap-2">
            {current && !allowed.includes(current) && (
              <Button size="sm" className="max-w-full" onClick={() => void allow(current)}>
                <span className="truncate">Turn on for {siteName(current)}</span>
              </Button>
            )}
            <Button size="sm" onClick={() => void allow(ALL_SITES)}>
              Turn on for all sites
            </Button>
          </div>
          {!current && (
            <p className="text-muted">For one site only: open that site and click the QuickAssist icon in the toolbar, then come back here.</p>
          )}
        </>
      )}
      {allowed.length > 0 && (
        <div className="flex min-h-11 items-center justify-between gap-3 border-t pt-3">
          <label htmlFor="show-bar">
            <span className="block font-medium">Show a bar when I select text</span>
            <span className="block text-muted">Buttons for Answer, Explain, Summarize and Code. Without it, only shortcuts and the right-click menu answer.</span>
          </label>
          <Switch id="show-bar" checked={bar} onCheckedChange={(showBar) => void setLocal({ showBar })} />
        </div>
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

import { useEffect, useState } from 'react'
import { Button } from '@ui/button'
import { logError } from '@/shared/log'
import { ALL_SITES, allowedSites } from '~/shared/sites'
import { allow } from './selection-button-sites'

/** The bar under selected text needs Chrome's permission. Until it is given nothing on a page tells that the bar exists. */
export function Invite() {
  const [isOff, setIsOff] = useState(false)
  useEffect(() => {
    const read = () => void allowedSites().then((sites) => setIsOff(sites.length === 0), (error) => logError('sites', error))
    read()
    const events = [chrome.permissions.onAdded, chrome.permissions.onRemoved]
    for (const event of events) event.addListener(read)
    return () => {
      for (const event of events) event.removeListener(read)
    }
  }, [])
  if (!isOff) return null
  return (
    <section aria-label="Answers beside selected text" className="space-y-2.5 rounded-control border p-4 text-sm">
      <h2 className="font-semibold">See answers under the text you select</h2>
      <p className="text-muted">Chrome needs your permission for that. Shortcuts on pages start working too. Nothing is sent until you press a button or a shortcut.</p>
      <Button variant="primary" size="sm" onClick={() => void allow(ALL_SITES)}>
        Turn on for all sites
      </Button>
    </section>
  )
}

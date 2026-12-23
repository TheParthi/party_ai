/** The quick panel: the assistant in a small window that shortcuts open beside other programs. */
import { useEffect } from 'react'
import { chat } from '@/panel/chat'
import { Shell } from '@/panel/shell'
import { Offline } from './frame'
import { native } from './native'

const isWriting = () => ['waiting', 'streaming'].includes(chat.get().activity)

export function QuickPanel() {
  // The cancel key belongs to other programs whenever there is nothing to cancel.
  useEffect(() => {
    let before = false
    return chat.subscribe(() => {
      const now = isWriting()
      if (now !== before) void native.panelWriting(now)
      before = now
    })
  }, [])
  return <Shell above={<Offline />} />
}

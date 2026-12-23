import { Maximize2, Pin, PinOff } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@ui/button'
import { useChat } from '@/panel/chat'
import { isPanel, native } from './native'
import { useSettings } from './settings'

/** Beside the title of the quick panel. The main window needs neither. */
export const PanelActions = () => isPanel() && <Actions />

function Actions() {
  const { conversationId, activity } = useChat()
  const { panelPinned } = useSettings()
  const label = panelPinned ? 'Stop keeping it in front' : 'Keep in front of other windows'
  const Icon = panelPinned ? PinOff : Pin
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        title={label}
        aria-pressed={panelPinned}
        onClick={() => void native.pinPanel(!panelPinned).catch((problem) => toast.error(String(problem)))}
      >
        <Icon aria-hidden />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Open in the main window"
        title="Open in the main window"
        disabled={!conversationId || activity !== 'idle'}
        onClick={() => conversationId && void native.expandPanel(conversationId)}
      >
        <Maximize2 aria-hidden />
      </Button>
    </>
  )
}

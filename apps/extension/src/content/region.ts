/** Lets the user choose an area of the visible page. Runs only when it is asked for. */
import { pickArea } from '@/shared/area'
import { CANCEL_REGION, type ContentMessage } from '~/shared/messages'

const scope = globalThis as {
  quickassistStopRegion?: () => void
  /** Set by background/capture.ts: the answer comes on the page as soon as the area is drawn. */
  quickassistAnswerInPage?: boolean
}

function startRegion() {
  const inPage = scope.quickassistAnswerInPage ?? false
  const send = (message: ContentMessage) => void chrome.runtime.sendMessage(message)
  // The page gets its keyboard back where it had it, so that nothing of the capture is left behind.
  const focused = document.activeElement
  const giveBack = () => focused instanceof HTMLElement && focused.isConnected && focused.focus({ preventScroll: true })
  const end = () => {
    chrome.runtime.onMessage.removeListener(onMessage)
    giveBack()
  }
  const { remove } = pickArea({
    hint: inPage ? 'Drag over the question. The answer comes when you let go. Esc cancels.' : 'Drag over the part you want to ask about. Esc cancels.',
    confirmOnRelease: inPage,
    onCancel: () => {
      end()
      send({ type: 'region-cancelled' })
    },
    onConfirm: (rect) => {
      end()
      const { innerWidth: width, innerHeight: height, visualViewport: visual } = window
      const message: ContentMessage = {
        type: 'region-selected',
        rect,
        viewport: {
          width,
          height,
          ratio: window.devicePixelRatio,
          visual: {
            offsetLeft: visual?.offsetLeft ?? 0,
            offsetTop: visual?.offsetTop ?? 0,
            scale: visual?.scale ?? 1,
            width: visual?.width ?? width,
            height: visual?.height ?? height,
          },
        },
      }
      // Two frames, so the screenshot no longer shows our outline.
      requestAnimationFrame(() => requestAnimationFrame(() => send(message)))
    },
  })
  function onMessage(message: unknown) {
    if (message === CANCEL_REGION) stop()
  }
  function stop() {
    end()
    remove()
  }
  chrome.runtime.onMessage.addListener(onMessage)
  return stop
}

// Asking twice replaces the first selection instead of stacking two.
scope.quickassistStopRegion?.()
scope.quickassistStopRegion = startRegion()

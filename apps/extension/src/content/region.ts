/** Lets the user choose an area of the visible page. Runs only when it is asked for. */
import { pickArea } from '@/shared/area'
import { CANCEL_REGION, type ContentMessage } from '~/shared/messages'

function startRegion() {
  const send = (message: ContentMessage) => void chrome.runtime.sendMessage(message)
  const end = () => chrome.runtime.onMessage.removeListener(onMessage)
  const { remove } = pickArea({
    hint: 'Drag over the part you want to ask about. Esc cancels.',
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
const scope = globalThis as { quickassistStopRegion?: () => void }
scope.quickassistStopRegion?.()
scope.quickassistStopRegion = startRegion()

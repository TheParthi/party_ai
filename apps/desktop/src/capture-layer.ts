/** The dimmed layer over one screen while the user chooses an area. */
import { pickArea } from '@/shared/area'
import { native } from './native'

export async function startLayer() {
  document.documentElement.style.background = 'transparent'
  document.body.style.background = 'transparent'
  // White, not green: the Windows application is black, white and grey (see theme.css). The layer inherits these from the page.
  const neutral = { signal: '#ffffff', 'signal-hover': '#d9d9db', 'signal-ink': '#0a0a0a' }
  for (const [name, value] of Object.entries(neutral)) document.documentElement.style.setProperty(`--quickassist-${name}`, value)
  const atOnce = await native.captureMode()
  const { offer } = pickArea({
    hint: atOnce
      ? 'Drag over the question. The answer comes when you let go. A click takes the whole window. Esc cancels.'
      : 'Drag over the part of the screen you want to ask about, or click a window. Esc cancels.',
    confirmOnRelease: atOnce,
    onCancel: () => void native.cancelCapture(null),
    onConfirm: ({ x, y, width, height }) => {
      const { innerWidth, innerHeight } = window
      void native.takeCapture({ x: x / innerWidth, y: y / innerHeight, width: width / innerWidth, height: height / innerHeight })
    },
  })
  const windows = await native.showLayer()
  const { innerWidth, innerHeight } = window
  offer(windows.map(({ x, y, width, height }) => ({ x: x * innerWidth, y: y * innerHeight, width: width * innerWidth, height: height * innerHeight })))
}

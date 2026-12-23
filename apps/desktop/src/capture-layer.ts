/** The dimmed layer over one screen while the user chooses an area. */
import { pickArea } from '@/shared/area'
import { native } from './native'

export function startLayer() {
  document.documentElement.style.background = 'transparent'
  document.body.style.background = 'transparent'
  const { offer } = pickArea({
    hint: 'Drag over the part of the screen you want to ask about, or click a window. Esc cancels.',
    onCancel: () => void native.cancelCapture(null),
    onConfirm: ({ x, y, width, height }) => {
      const { innerWidth, innerHeight } = window
      void native.takeCapture({ x: x / innerWidth, y: y / innerHeight, width: width / innerWidth, height: height / innerHeight })
    },
  })
  void native.showLayer().then((windows) => {
    const { innerWidth, innerHeight } = window
    offer(windows.map(({ x, y, width, height }) => ({ x: x * innerWidth, y: y * innerHeight, width: width * innerWidth, height: height * innerHeight })))
  })
}

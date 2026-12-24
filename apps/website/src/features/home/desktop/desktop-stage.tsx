/** A Windows screen with the app on it. The first capture happens by itself, the rest is up to the visitor. */
import { useEffect, useEffectEvent, useRef } from 'react'
import { Bar } from './bar'
import { callAt } from './call'
import { Card } from './cards'
import { useDesktop } from './use-desktop'
import { Wallpaper } from './wallpaper'
import { CallWindow, MailWindow } from './windows'

export function DesktopStage() {
  const stage = useRef<HTMLDivElement>(null)
  const desktop = useDesktop()
  const { mode, time, capture } = desktop

  const onSeen = useEffectEvent(() => mode === 'rest' && capture())
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return
        seen.disconnect()
        onSeen()
      },
      { threshold: 0.55 },
    )
    seen.observe(stage.current!)
    return () => seen.disconnect()
  }, [])

  const inCall = mode === 'listening' || mode === 'paused'
  return (
    <div ref={stage} role="group" aria-label="Demo: a Windows screen with Party" className="desktop">
      <Wallpaper />
      <CallWindow
        speaking={mode === 'listening' && callAt(time).speaking}
        className="top-[12%] right-3 h-[34%] w-[82%] sm:top-[24%] sm:right-[4%] sm:h-[56%] sm:w-[38%]"
      />
      <MailWindow className="bottom-4 left-3 w-[calc(100%-1.5rem)] sm:bottom-[7%] sm:left-[4%] sm:w-[46%]" />
      {inCall && <div aria-hidden className="absolute inset-0 bg-overlay/30" />}
      {mode === 'reading' && <div aria-hidden className="shutter" />}
      <div className="absolute inset-x-3 top-3 z-10 flex flex-col items-center gap-2 sm:top-5">
        <Bar desktop={desktop} />
        <div className="w-full max-w-[31rem]">
          <Card desktop={desktop} />
        </div>
      </div>
    </div>
  )
}

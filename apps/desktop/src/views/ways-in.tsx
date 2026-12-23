import { Way } from '@/panel/conversation/way'

export function WaysIn() {
  return (
    <dl className="pt-2 text-sm">
      <Way name="Screen">Under Image, press Capture and choose any part of your screen.</Way>
      <Way name="Text">Copy it in any program, then press Paste under Text.</Way>
      <Way name="Browser">Your conversations are the same as in the QuickAssist extension.</Way>
    </dl>
  )
}

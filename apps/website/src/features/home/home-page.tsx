import { usePage } from '@/lib/use-page'
import { Hero } from './hero'
import { Honest, OnAPage, OutsideTheBrowser, Prices, TryIt, WhichOne } from './sections'

export function Component() {
  usePage(
    'Select a question, press a key, read the answer',
    'Party is an AI assistant for Chrome, Edge and Windows. Select a question on any page, press a key, and the answer opens below it.',
  )
  return (
    <>
      <Hero />
      <OnAPage />
      <OutsideTheBrowser />
      <WhichOne />
      <Prices />
      <Honest />
      <TryIt />
    </>
  )
}

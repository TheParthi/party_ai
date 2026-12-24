/** The call in the demo, as a function of the time that has passed. No sound, no microphone, no AI. */
export type Line = { at: number; text: string; answer?: string }

export const CALL: Line[] = [
  { at: 500, text: 'Hi, thank you for sending the quote.' },
  { at: 2_900, text: 'Forty-five thousand is fine for us.' },
  {
    at: 5_300,
    text: 'How much is that with eighteen percent GST?',
    answer: '₹53,100. GST is 18 percent of ₹45,000, which is ₹8,100. Together that makes ₹53,100.',
  },
  {
    at: 13_500,
    text: 'Good. And per month, if we pay in six equal parts?',
    answer: '₹8,850 a month. That is ₹53,100 divided by 6.',
  },
]
export const END = 21_000

const WORD = 210
const THINK = 700
const WRITE = 90

const words = (text: string) => text.split(' ')
const first = (text: string, count: number) => words(text).slice(0, Math.max(0, count)).join(' ')

export type Heard = { text: string; final: boolean; isQuestion: boolean }
export type CallState = {
  lines: Heard[]
  speaking: boolean
  /** The newest question, and as much of its answer as is written. */
  question: { text: string; answer: string; done: boolean } | null
}

export function callAt(time: number): CallState {
  const state: CallState = { lines: [], speaking: false, question: null }
  for (const { at, text, answer } of CALL) {
    if (time < at) break
    const spoken = Math.ceil((time - at) / WORD)
    const final = spoken > words(text).length
    state.speaking = !final
    state.lines.push({ text: first(text, spoken), final, isQuestion: final && answer !== undefined })
    const heard = at + words(text).length * WORD + THINK
    if (answer && final) {
      const written = Math.floor((time - heard) / WRITE)
      state.question = { text, answer: first(answer, written), done: written >= words(answer).length }
    }
  }
  return state
}

/** 0:07 */
export const clock = (time: number) =>
  `${Math.floor(time / 60_000)}:${String(Math.floor(time / 1000) % 60).padStart(2, '0')}`

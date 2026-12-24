/** The page a visitor can try Party on, and the answers to it. All of it is written in advance; nothing asks an AI. */
import type { Block } from '../writing'

export type ActionId = 'answer' | 'explain' | 'summarize' | 'translate' | 'rewrite' | 'code' | 'picture'
export type PassageId = 'question' | 'paragraph' | 'problem' | 'chart'

export const ACTIONS: Record<ActionId, { key: string; verb: string; title: string }> = {
  answer: { key: 'A', verb: 'Answer', title: 'Answer' },
  explain: { key: 'E', verb: 'Explain', title: 'Explanation' },
  summarize: { key: 'S', verb: 'Summarize', title: 'Summary' },
  translate: { key: 'T', verb: 'Translate', title: 'Translation' },
  rewrite: { key: 'R', verb: 'Rewrite', title: 'Rewritten text' },
  code: { key: 'C', verb: 'Write a program', title: 'Program' },
  picture: { key: 'X', verb: 'Answer a part of the page', title: 'Answer' },
}

export const PASSAGES: Record<PassageId, string> = {
  paragraph:
    'In summer the land heats up faster than the sea. Warm air rises over the north-west of India and leaves low pressure behind. Wet wind from the Indian Ocean flows in to fill it. From June to September it brings about three quarters of the rain of the whole year.',
  question: 'Why does the rain stop in September?',
  problem: 'Write a program that finds the month with the most rain.',
  chart: 'Which month gets the most rain?',
}

export const CHART = [
  { month: 'May', rain: 20 },
  { month: 'Jun', rain: 520 },
  { month: 'Jul', rain: 840 },
  { month: 'Aug', rain: 570 },
  { month: 'Sep', rain: 330 },
  { month: 'Oct', rain: 80 },
]

export const ANSWERS: Record<PassageId, Partial<Record<ActionId, Block[]>>> = {
  question: {
    answer: [
      {
        text: 'The land cools down faster than the sea. By September the low pressure over the north-west is weak, so it no longer pulls in the wet wind.',
      },
      { text: 'Dry air from the land takes its place. The rain ends in the north-west first and in the south last.' },
    ],
  },
  paragraph: {
    explain: [
      {
        text: 'Think of a kitchen. Hot air rises above the stove, and cooler air moves in along the floor. In summer the land is the stove and the ocean is the floor.',
      },
      { text: 'The air that moves in has crossed a warm sea, so it is full of water. That water falls as rain.' },
    ],
    summarize: [
      {
        text: 'Land heats faster than sea, so wet ocean wind is drawn over India from June to September. It brings about 75 percent of the year’s rain.',
      },
    ],
    translate: [
      {
        lang: 'hi',
        text: 'गर्मियों में ज़मीन समुद्र से जल्दी गरम होती है। उत्तर-पश्चिम भारत के ऊपर गरम हवा उठती है और वहाँ कम दबाव बन जाता है। उसे भरने के लिए हिंद महासागर से नम हवा आती है। जून से सितंबर तक वह साल भर की बारिश का लगभग तीन चौथाई हिस्सा लाती है।',
      },
    ],
    rewrite: [
      {
        text: 'Each summer the land warms faster than the sea. Rising air leaves low pressure over north-west India, and moist ocean wind moves in. Between June and September it brings roughly three quarters of the year’s rain.',
      },
    ],
  },
  problem: {
    code: [
      {
        language: 'Python',
        code: 'rain = {"June": 520, "July": 840, "August": 570}\n\nwettest = max(rain, key=rain.get)\nprint(wettest, rain[wettest])',
      },
      { text: 'It prints July 840. max compares the months by their rain, because key=rain.get looks up the number.' },
    ],
  },
  chart: {
    picture: [
      { text: 'July, with 840 mm. June has 520 mm and August 570 mm.' },
      { text: 'July alone brings 36 percent of the 2,360 mm in this chart.' },
    ],
  },
}

/** What the bar under a selection offers. The other keys work too. */
export const OFFERED: Record<PassageId, ActionId[]> = {
  question: ['answer'],
  paragraph: ['explain', 'summarize', 'translate'],
  problem: ['code'],
  chart: ['picture'],
}

export const passageFor = (action: ActionId) => (Object.keys(ANSWERS) as PassageId[]).find((id) => ANSWERS[id][action])!

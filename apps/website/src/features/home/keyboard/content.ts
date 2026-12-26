import type { Block } from '../writing'

export type SketchKind = 'panel' | 'to-panel' | 'hidden'
export type KeyInfo = {
  name: string
  does: string
  title?: string
  /** What is selected on the page, and what Party makes of it. */
  example?: { from: string; picture?: boolean; to: Block[] }
  sketch?: SketchKind
}

/** The rows of a keyboard around the keys that Party uses at first. */
export const ROWS = ['QWERTY', 'ASDFGH', 'ZXCVBN']

export const KEYS: Record<string, KeyInfo> = {
  Q: {
    name: 'Open the panel',
    does: 'A panel at the side for a longer conversation. It can read the whole page too.',
    sketch: 'panel',
  },
  W: {
    name: 'Ask in the panel',
    does: 'Takes the selected text to the panel, so that you can add a question of your own.',
    sketch: 'to-panel',
  },
  E: {
    name: 'Explain',
    does: 'Says the same thing in easier words.',
    title: 'Explanation',
    example: {
      from: 'Force majeure releases both parties from their obligations.',
      to: [
        {
          text: 'If something happens that nobody could prevent, such as a flood, neither side has to do what the contract asks.',
        },
      ],
    },
  },
  R: {
    name: 'Rewrite',
    does: 'Keeps the meaning and improves the wording.',
    title: 'Rewritten text',
    example: {
      from: 'Kindly do the needful and revert back at the earliest.',
      to: [{ text: 'Please take care of this and reply as soon as you can.' }],
    },
  },
  T: {
    name: 'Translate',
    does: 'Into the language that you choose in the settings.',
    title: 'Translation',
    example: {
      from: 'El pedido llegará el jueves por la mañana.',
      to: [{ text: 'The order will arrive on Thursday morning.' }],
    },
  },
  A: {
    name: 'Answer',
    does: 'Answers the question that you selected.',
    title: 'Answer',
    example: {
      from: 'What is 18 percent of 45,000?',
      to: [{ text: '8,100. One percent is 450, and 18 times 450 is 8,100.' }],
    },
  },
  S: {
    name: 'Summarize',
    does: 'Leaves only what matters in a long text.',
    title: 'Summary',
    example: {
      from: 'The committee met on Tuesday, heard three reports, talked about the budget for two hours and agreed to buy the smaller van.',
      to: [{ text: 'They are buying the smaller van.' }],
    },
  },
  H: {
    name: 'Hide or show',
    does: 'Puts the answer away and brings it back, also while it is being written.',
    sketch: 'hidden',
  },
  X: {
    name: 'Answer the whole page',
    does: 'For everything that is not text: a formula, a chart or a photo. Party takes a picture of the page you see. Hold Shift too, and you drag over a part.',
    title: 'Answer',
    example: {
      from: 'x² − 5x + 6 = 0',
      picture: true,
      to: [{ text: 'x = 2 or x = 3, because (x − 2)(x − 3) = 0.' }],
    },
  },
  C: {
    name: 'Write a program',
    does: 'Writes the program that the text asks for. To find the mistake in code you select, right-click it and choose Party.',
    title: 'Program',
    example: {
      from: 'Count how often each word appears in a text.',
      to: [
        { language: 'Python', code: 'from collections import Counter\n\nprint(Counter(text.lower().split()))' },
        { text: 'lower makes “The” and “the” the same word.' },
      ],
    },
  },
}

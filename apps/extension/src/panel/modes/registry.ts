/**
 * The ways to ask. A mode is one entry here and one component that renders `<Composer>`; the panel, the shortcuts
 * and the empty conversation need nothing else.
 */
import { lazy, type ComponentType } from 'react'
import { Code, Image, MessageCircleQuestion, TextSelect, type LucideIcon } from 'lucide-react'
import type { Mode } from '@/shared/intents'
import type { TaskType } from '@/shared/ready'

export type ModeProps = {
  /** Characters of the longest question the server accepts. */
  limit: number
}

export type ModeDefinition = {
  id: Mode
  label: string
  icon: LucideIcon
  /** The server must have a model for this task. */
  task: TaskType
  /** Fills an empty conversation. */
  opening: string
  about: string
  /** Shown in place of the question field when the server is not ready for this mode. */
  missing: string
  Component: ComponentType<ModeProps>
}

const load = {
  ask: () => import('./ask'),
  text: () => import('./text'),
  image: () => import('./image'),
  code: () => import('./code'),
}
/** So that the first change of mode does not show an empty field. */
export const preloadModes = () => Promise.all(Object.values(load).map((start) => start()))

export const MODES: ModeDefinition[] = [
  {
    id: 'ask',
    label: 'Ask',
    icon: MessageCircleQuestion,
    task: 'GENERAL_TEXT',
    opening: 'What do you want to know?',
    about: 'Ask anything, then keep asking. Each answer remembers the conversation so far.',
    missing: 'Questions are not set up on this server yet.',
    Component: lazy(load.ask),
  },
  {
    id: 'text',
    label: 'Text',
    icon: TextSelect,
    task: 'GENERAL_TEXT',
    opening: 'What are you reading?',
    about: 'Take the text you selected, the whole page, or paste some. Then have it explained, summarized, improved or translated, or ask your own question.',
    missing: 'Questions about text are not set up on this server yet.',
    Component: lazy(load.text),
  },
  {
    id: 'image',
    label: 'Image',
    icon: Image,
    task: 'IMAGE',
    opening: 'What are you looking at?',
    about: 'For charts, screenshots and diagrams: ask about a picture, or about part of the page as a picture.',
    missing: 'Image questions are not set up on this server yet.',
    Component: lazy(load.image),
  },
  {
    id: 'code',
    label: 'Code',
    icon: Code,
    task: 'CODING',
    opening: 'What should the code do?',
    about: 'Paste a problem for a complete solution and why it works. Paste code to have it explained, fixed, reviewed or tested.',
    missing: 'Code questions are not set up on this server yet.',
    Component: lazy(load.code),
  },
]

export const modeOf = (id: Mode) => MODES.find((mode) => mode.id === id)!

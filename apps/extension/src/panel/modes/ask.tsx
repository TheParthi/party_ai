import { question } from '../compose'
import { Composer } from '../composer/composer'
import type { ModeProps } from './registry'

export default function AskMode({ limit }: ModeProps) {
  return <Composer label="Your question" placeholder="Ask a question" build={question} limit={limit} />
}

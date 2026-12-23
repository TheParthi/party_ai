/** What can be done with a picture. The instructions behind each action live in the backend. */
import type { Schema } from '@quickassist/shared-types'

export type ImageAction = Schema<'ImageAction'>
export type ImagePreset = Exclude<ImageAction, 'ASK'>

/** `request` is how it reads in the conversation. The backend stores the same words. */
export const IMAGE_ACTIONS: Record<ImagePreset, { label: string; request: string }> = {
  QUESTION: { label: 'Answer', request: 'Answer the question in this image.' },
  DESCRIBE: { label: 'Explain', request: 'Explain what this image shows.' },
  EXTRACT_TEXT: { label: 'Copy the text', request: 'Copy the text in this image.' },
  DIAGRAM: { label: 'Explain a diagram', request: 'Explain this diagram.' },
  CHART: { label: 'Read a chart or table', request: 'Read this chart or table.' },
  MATH: { label: 'Solve the mathematics', request: 'Solve the mathematics in this image.' },
  CODE: { label: 'Explain the code', request: 'Explain the code in this image.' },
  ERROR: { label: 'Explain an error', request: 'Explain the error in this image.' },
}
export const DIRECT: ImagePreset[] = ['QUESTION', 'DESCRIBE', 'EXTRACT_TEXT']
export const FURTHER: ImagePreset[] = ['DIAGRAM', 'CHART', 'MATH', 'CODE', 'ERROR']

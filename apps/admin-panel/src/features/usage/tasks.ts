import type { Schema } from '@quickassist/shared-types'
import { humanize } from '@/lib/format'

type TaskType = Schema<'TaskType'>

const TASKS: Record<TaskType, string> = {
  GENERAL_TEXT: 'Text',
  CODING: 'Coding',
  IMAGE: 'Images',
  MEETING_STT: 'Meetings',
  RESUME: 'Resumes',
}

/** Named first by task, because the same action means different things for a text and a picture. */
const OWN_ACTIONS: Partial<Record<TaskType, Record<string, string>>> = {
  IMAGE: {
    DESCRIBE: 'Explain a picture',
    DIAGRAM: 'Diagram',
    CHART: 'Chart or table',
    MATH: 'Mathematics',
    QUESTION: 'Question in a picture',
    CODE: 'Code in a picture',
    ERROR: 'Error in a picture',
    EXTRACT_TEXT: 'Copy the text',
  },
  CODING: {
    SOLVE: 'Solve a problem',
    DEBUG: 'Fix an error',
    OPTIMIZE: 'Optimize',
    REVIEW: 'Review',
    TEST_CASES: 'Test cases',
  },
}

const ACTIONS: Record<string, string> = {
  ASK: 'Question',
  ANSWER: 'Answer a question',
  CLASSIFY: 'Find out what kind a question is',
  EXPLAIN: 'Explain',
  SUMMARIZE: 'Summarize',
  KEY_POINTS: 'Key points',
  NOTES: 'Notes',
  REWRITE: 'Rewrite',
  IMPROVE: 'Improve writing',
  FIX_GRAMMAR: 'Fix grammar',
  SIMPLIFY: 'Simplify',
  EXPAND: 'Expand',
  TRANSLATE: 'Translate',
  EXPLAIN_TECHNICAL: 'Explain technical text',
  EXPLAIN_ERROR: 'Explain an error',
  EXPLAIN_PAGE: 'Explain a page',
  MEETING: 'Suggestion in a meeting',
  HISTORY_SUMMARY: 'Notes on a long conversation',
}

/** What a request was for, in words. The category is empty for requests from before categories existed. */
export function taskLabel(task: TaskType, category: string | null) {
  return category ? `${TASKS[task]}: ${OWN_ACTIONS[task]?.[category] ?? ACTIONS[category] ?? humanize(category)}` : `${TASKS[task]}: not recorded`
}

/** One value for both parts, so that one choice can filter by them. */
export const taskKey = (task: TaskType, category: string | null) => (category ? `${task}.${category}` : task)

export function readTaskKey(key: string) {
  const [task_type = '', category = ''] = key.split('.')
  return { task_type, category }
}

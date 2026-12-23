/** Choices that are kept with the account. */

export const LENGTHS = [
  { value: 'CONCISE', label: 'Concise', description: 'The answer, and little else' },
  { value: 'BALANCED', label: 'Balanced', description: 'Explanation and examples where they help' },
  { value: 'DETAILED', label: 'Detailed', description: 'Thorough, under headings' },
] as const

export const LEVELS = [
  { value: 'BEGINNER', label: 'For beginners', description: 'Every term explained, with small examples' },
  { value: 'INTERVIEW', label: 'For interviews', description: 'What to say aloud, and the questions that follow' },
  { value: 'ADVANCED', label: 'For experts', description: 'Design, guarantees and trade-offs' },
] as const

export const CODE_STYLES = [
  { value: 'CLEAN', label: 'Clear names, few comments' },
  { value: 'COMMENTED', label: 'Commented step by step' },
  { value: 'COMPACT', label: 'As short as is readable' },
] as const

export const CODE_ORDERS = [
  { value: 'CODE_FIRST', label: 'The code first' },
  { value: 'EXPLANATION_FIRST', label: 'The explanation first' },
] as const

export const LANGUAGES = (
  'Arabic Bengali Chinese Dutch English French German Gujarati Hindi Indonesian Italian Japanese Kannada Korean ' +
  'Malayalam Marathi Polish Portuguese Punjabi Russian Spanish Tamil Telugu Turkish Ukrainian Urdu Vietnamese'
).split(' ')

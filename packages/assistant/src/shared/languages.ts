/** The programming languages whose code gets colours, and how their names are written. */
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import go from 'highlight.js/lib/languages/go'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import python from 'highlight.js/lib/languages/python'
import sql from 'highlight.js/lib/languages/sql'
import typescript from 'highlight.js/lib/languages/typescript'

export const languages = { bash, c, cpp, go, java, javascript, json, python, sql, typescript }

const NAMES: Record<string, string> = {
  bash: 'Bash', c: 'C', cpp: 'C++', 'c++': 'C++', css: 'CSS', go: 'Go', html: 'HTML', java: 'Java', javascript: 'JavaScript',
  js: 'JavaScript', json: 'JSON', jsx: 'JSX', py: 'Python', python: 'Python', sh: 'Shell', shell: 'Shell', sql: 'SQL',
  ts: 'TypeScript', tsx: 'TSX', typescript: 'TypeScript',
} // prettier-ignore

/** What stands above a program. `language` is what the model wrote after the three marks. */
export const languageName = (language?: string | null) => (language ? (NAMES[language.toLowerCase()] ?? language) : 'Code')

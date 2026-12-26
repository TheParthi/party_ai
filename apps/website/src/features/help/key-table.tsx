import { Keys } from '@/components/keys'

const EXTENSION = [
  ['Alt+A', 'Answer the selected question'],
  ['Alt+E', 'Explain the selected text'],
  ['Alt+S', 'Summarize it'],
  ['Alt+T', 'Translate it'],
  ['Alt+R', 'Rewrite it'],
  ['Alt+C', 'Write a program for it'],
  ['Alt+X', 'Answer the page you see, as a picture'],
  ['Alt+Shift+X', 'Answer a part of the page as a picture'],
  ['Alt+W', 'Ask about it in the panel'],
  ['Alt+H', 'Hide or show the answer'],
  ['Alt+Q', 'Show or hide the panel'],
]
const APP = [
  ['Ctrl+2', 'Answer the question on the whole screen'],
  ['Ctrl+Shift+2', 'Answer a part of the screen'],
  ['Ctrl+3', 'Listen to a call, or stop'],
  ['Ctrl+Shift+A', 'Answer the selected question'],
  ['Ctrl+1', 'Hide or show the bar'],
  ['Ctrl+4', 'Hide or show the answer'],
]

export function KeyTables() {
  return (
    <div className="grid gap-x-12 gap-y-10 md:grid-cols-2">
      <KeyTable name="Browser extension" rows={EXTENSION} change="Settings, Shortcuts" />
      <KeyTable name="Windows app" rows={APP} change="Settings, Edit shortcuts" />
    </div>
  )
}

function KeyTable({ name, rows, change }: { name: string; rows: string[][]; change: string }) {
  return (
    <div>
      <table className="w-full text-left">
        <caption className="pb-3 text-left text-xl font-semibold">{name}</caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">Keys</th>
            <th scope="col">What they do</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([keys, does]) => (
            <tr key={keys} className="border-t">
              <td className="w-36 py-2.5 pr-4 align-top">
                <Keys keys={keys!} className="text-sm" />
              </td>
              <td className="py-2.5">{does}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t pt-3 text-muted">You can change all of them under {change}.</p>
    </div>
  )
}

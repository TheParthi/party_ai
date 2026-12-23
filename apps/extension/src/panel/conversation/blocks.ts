/**
 * Cuts Markdown into parts that can be drawn on their own, so that a growing answer only draws its last part again.
 * A cut is made at an empty line, except inside code, lists and quotes, where the empty line belongs to the text.
 */
export function splitBlocks(text: string): string[] {
  // Links and footnotes can be defined far away from where they are used.
  if (/^ {0,3}\[[^\]]+\]:/m.test(text)) return [text]
  const blocks: string[] = []
  let block: string[] = []
  let fence = ''
  let afterGap = false
  for (const line of text.split('\n')) {
    if (afterGap && line.trim() && !/^(\s|[-*+]\s|\d+[.)]\s|>)/.test(line)) {
      blocks.push(block.join('\n'))
      block = []
    }
    const mark = line.match(/^\s*(`{3,}|~{3,})(.*)$/)
    if (mark && !fence) fence = mark[1]!
    else if (mark && mark[1]!.startsWith(fence) && !mark[2]!.trim()) fence = ''
    afterGap = !fence && (line.trim() === '' ? block.length > 0 : false)
    block.push(line)
  }
  blocks.push(block.join('\n'))
  return blocks
}

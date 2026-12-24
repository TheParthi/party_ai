/**
 * Runs in a page: the texts on it that stand out too little from what is behind them, by the WCAG rule (4.5 to 1, large text 3 to 1).
 * What is see-through is judged on black and on white, because anything can lie behind it. Texts on pictures and gradients are left out.
 */
export function unreadable() {
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const read = (colour) => {
    canvas.clearRect(0, 0, 1, 1)
    canvas.fillStyle = colour
    canvas.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data
    return [r, g, b, a / 255]
  }
  const over = ([r, g, b, a], ground) => [r, g, b].map((part, at) => part * a + ground[at] * (1 - a))
  const light = (colour) => {
    const [r, g, b] = colour.map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const contrast = (one, other) => {
    const [high, low] = [light(one), light(other)].sort((a, b) => b - a)
    return (high + 0.05) / (low + 0.05)
  }
  const found = []
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (texts.nextNode()) {
    const words = texts.currentNode.textContent.trim()
    const element = texts.currentNode.parentElement
    if (!words || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || element.closest('[aria-hidden=true],:disabled,[aria-disabled=true],[data-disabled],.sr-only,option,script,style')) continue
    const { width, height } = element.getBoundingClientRect()
    if (width < 2 || height < 2) continue
    const layers = []
    let isPicture = false
    for (let at = element; at; at = at.parentElement) {
      const { backgroundColor, backgroundImage } = getComputedStyle(at)
      isPicture ||= backgroundImage !== 'none'
      const layer = read(backgroundColor)
      if (layer[3]) layers.push(layer)
      if (isPicture || layer[3] === 1) break
    }
    if (isPicture) continue
    const { color, fontSize, fontWeight } = getComputedStyle(element)
    const isLarge = parseFloat(fontSize) >= 24 || (parseFloat(fontSize) >= 18.66 && fontWeight >= 700)
    const worst = Math.min(
      ...[[0, 0, 0], [255, 255, 255]].map((behind) => {
        const ground = layers.reduceRight((below, layer) => over(layer, below), behind)
        return contrast(over(read(color), ground), ground)
      }),
    )
    if (worst < (isLarge ? 3 : 4.5)) found.push(`“${words.slice(0, 60)}” ${worst.toFixed(1)} to 1`)
  }
  return [...new Set(found)]
}

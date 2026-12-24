// Draws every icon of the product from the two logo files beside this one. Run it only when the logo changes:
//   node packages/ui/brand/icons.mjs
// The results are committed. The small drawing has fewer and thicker lines, so it stays readable at 16 to 24 pixels.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const here = (path) => new URL(path, import.meta.url)
const apps = (path) => here(`../../../apps/${path}`)
const large = readFileSync(here('logo.svg'), 'utf8')
const small = readFileSync(here('logo-small.svg'), 'utf8')

const browser = await chromium.launch({ channel: 'chromium' })
const page = await browser.newPage()

/** The picture as a PNG and as plain pixels. */
async function draw(size) {
  const [png, pixels] = await page.evaluate(
    async ([source, size]) => {
      const picture = new Image()
      picture.src = `data:image/svg+xml,${encodeURIComponent(source.replace('<svg ', `<svg width="${size}" height="${size}" `))}`
      await picture.decode()
      const canvas = Object.assign(document.createElement('canvas'), {
        width: size,
        height: size,
      })
      const context = canvas.getContext('2d')
      context.drawImage(picture, 0, 0, size, size)
      return [canvas.toDataURL('image/png').split(',')[1], Array.from(context.getImageData(0, 0, size, size).data)]
    },
    [size <= 24 ? small : large, size],
  )
  return { size, png: Buffer.from(png, 'base64'), pixels }
}

/** Windows wants plain pictures in an .ico file, and only the largest one as a PNG. */
function bitmap({ size, pixels }) {
  const maskRow = Math.ceil(size / 32) * 4
  const data = Buffer.alloc(40 + size * size * 4 + maskRow * size)
  data.writeUInt32LE(40, 0)
  data.writeInt32LE(size, 4)
  data.writeInt32LE(size * 2, 8)
  data.writeUInt16LE(1, 12)
  data.writeUInt16LE(32, 14)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [red, green, blue, alpha] = pixels.slice((y * size + x) * 4, (y * size + x) * 4 + 4)
      data.set([blue, green, red, alpha], 40 + ((size - 1 - y) * size + x) * 4)
    }
  return data
}

function ico(pictures) {
  const head = Buffer.alloc(6 + pictures.length * 16)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(pictures.length, 4)
  const bodies = pictures.map((picture) => (picture.size === 256 ? picture.png : bitmap(picture)))
  let offset = head.length
  pictures.forEach(({ size }, index) => {
    const at = 6 + index * 16
    head[at] = head[at + 1] = size % 256
    head.writeUInt16LE(1, at + 4)
    head.writeUInt16LE(32, at + 6)
    head.writeUInt32LE(bodies[index].length, at + 8)
    head.writeUInt32LE(offset, at + 12)
    offset += bodies[index].length
  })
  return Buffer.concat([head, ...bodies])
}

const drawn = new Map()
for (const size of [16, 24, 32, 48, 64, 128, 180, 256, 512]) drawn.set(size, await draw(size))
await browser.close()

const save = (path, size) => writeFileSync(apps(path), drawn.get(size).png)
for (const app of ['admin-panel', 'website']) {
  mkdirSync(apps(`${app}/public/`), { recursive: true })
  copyFileSync(here('logo.svg'), apps(`${app}/public/favicon.svg`))
}
save('website/public/apple-touch-icon.png', 180)
for (const size of [16, 32, 48, 128]) save(`extension/public/icons/${size}.png`, size)
const windows = 'desktop/src-tauri/icons/'
save(`${windows}32x32.png`, 32)
save(`${windows}128x128.png`, 128)
save(`${windows}128x128@2x.png`, 256)
save(`${windows}icon.png`, 512)
// The program reads its own icon from the first picture in the file.
writeFileSync(apps(`${windows}icon.ico`), ico([32, 16, 24, 48, 64, 256].map((size) => drawn.get(size))))

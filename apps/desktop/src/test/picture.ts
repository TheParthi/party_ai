/** jsdom cannot open pictures. */
export function readyPicture() {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
  vi.stubGlobal('fetch', () => Promise.resolve({ blob: () => Promise.resolve({ size: png.length, slice: () => ({ arrayBuffer: () => Promise.resolve(png.buffer) }) }) }))
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 40, height: 30, close: () => undefined }))
}

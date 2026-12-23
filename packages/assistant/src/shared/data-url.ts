/** Works in pages and in the service worker, which has no FileReader. */
export async function toDataUrl(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let text = ''
  for (let start = 0; start < bytes.length; start += 32_768) text += String.fromCharCode(...bytes.subarray(start, start + 32_768))
  return `data:${blob.type};base64,${btoa(text)}`
}

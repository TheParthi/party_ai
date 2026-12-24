/** "3.6 MB", as Windows shows it. */
export function formatSize(bytes: number) {
  const megabytes = bytes / 1024 ** 2
  return megabytes < 1 ? `${Math.round(bytes / 1024)} KB` : `${megabytes.toFixed(1)} MB`
}

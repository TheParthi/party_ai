/** Errors go to the extension's own console, without page text, images or tokens. */
export function logError(where: string, error: unknown) {
  const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  console.warn(`[QuickAssist] ${where}: ${reason.slice(0, 300)}`)
}

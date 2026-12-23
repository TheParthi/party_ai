/** Tests must never open windows over the user's work. */
export function mustBeOffScreen() {
  if (process.platform !== 'win32' || process.env.QA_HIDDEN_DESKTOP || process.env.QA_ON_SCREEN) return
  throw new Error('This opens windows. Start it with "npm run", which uses a hidden desktop, or set QA_ON_SCREEN=1 to watch it.')
}

// Runs before the first paint so the page never flashes the wrong theme. Kept as a file for the CSP.
;(function () {
  var theme = null
  try {
    theme = localStorage.getItem('qa-theme')
  } catch {
    // Storage can be blocked; the first look is used.
  }
  // Party is dark until somebody chooses otherwise.
  var dark = theme === 'SYSTEM' ? matchMedia('(prefers-color-scheme: dark)').matches : theme !== 'LIGHT'
  document.documentElement.classList.toggle('dark', dark)
})()

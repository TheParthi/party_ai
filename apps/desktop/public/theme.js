// Runs before the first paint so the page never flashes the wrong theme. Kept as a file for the CSP.
;(function () {
  var theme = null
  try {
    theme = localStorage.getItem('qa-theme')
  } catch {
    // Storage can be blocked; the system theme is used.
  }
  var dark = theme === 'DARK' || (theme !== 'LIGHT' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
})()

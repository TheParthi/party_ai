/** While the first page is being loaded. The header is there already. */
export function Splash() {
  return (
    <div className="page grid min-h-[60dvh] place-content-center">
      <p role="status" className="text-muted">
        Loading
      </p>
    </div>
  )
}

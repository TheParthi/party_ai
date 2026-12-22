import { useSearchParams } from 'react-router'

/** Filters and the page number of a list, kept in the URL so that a view can be reloaded and shared. */
export function useListParams(pageSize: number) {
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Math.trunc(Number(params.get('page'))) || 1)

  function update(changes: Record<string, string>, options?: { replace?: boolean }) {
    setParams((previous) => {
      const next = new URLSearchParams(previous)
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value)
        else next.delete(key)
      }
      return next
    }, options)
  }

  return {
    page,
    offset: (page - 1) * pageSize,
    get: (key: string) => params.get(key) ?? '',
    /** A value the URL may hold, or "" when someone typed something else into the address bar. */
    pick: <T extends string>(key: string, allowed: readonly T[]) =>
      allowed.find((value) => value === params.get(key)) ?? ('' as const),
    /** Change filters. Goes back to page 1. */
    setFilters: (changes: Record<string, string>) => update({ ...changes, page: '' }, { replace: true }),
    setPage: (next: number) => update({ page: next > 1 ? String(next) : '' }),
    clear: () => setParams({}, { replace: true }),
  }
}

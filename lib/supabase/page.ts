/**
 * Reading a whole table, not just the first page.
 *
 * PostgREST caps a single response, so a plain `select()` silently returns a
 * prefix once a deck grows. Every count the readiness view shows would then be
 * an understatement presented as fact, which is the constitution's fifth
 * principle inverted. The import store hit the same edge for a different
 * reason — a truncated set of held ids reports existing cards as new.
 */

import 'server-only'

export type PagedResult = { data: unknown; error: { message: string } | null }

const PAGE_SIZE = 1000

/**
 * `build` is called once per page with an inclusive range. It must impose a
 * stable order, or two pages can overlap and miss rows between them.
 */
export async function selectAllRows<T>(
  build: (from: number, to: number) => PromiseLike<PagedResult>,
  pageSize: number = PAGE_SIZE,
): Promise<T[]> {
  const all: T[] = []

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await build(from, from + pageSize - 1)
    if (error) throw new Error(error.message)

    const rows = (data ?? []) as T[]
    all.push(...rows)
    if (rows.length < pageSize) return all
  }
}

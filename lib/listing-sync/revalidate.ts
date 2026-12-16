/**
 * Cache revalidation after publish/unpublish/incremental changes. Route handlers pass one that calls
 * `revalidatePath('/', 'layout')` for the whole site and `revalidatePath(path)` per page (this module stays free
 * of `next/*` so the CLI can import it); the CLI passes null and the step records that it was skipped.
 *
 * Publish, unpublish and structured changes revalidate the whole site (cards and lists change). A Website Copy
 * mirror only revalidates the pages that show the changed copy (cards show no copy).
 */

export type Revalidator = {
  label: string
  revalidateSite(): void | Promise<void>
  /** Page paths, e.g. `/inventory/1658-n-burling` and its unit pages. */
  revalidatePaths(paths: string[]): void | Promise<void>
}

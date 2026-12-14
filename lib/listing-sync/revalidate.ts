/**
 * Cache revalidation after publish/unpublish/incremental changes. Route handlers pass one that calls
 * `revalidatePath('/', 'layout')` (this module stays free of `next/*` so the CLI can import it);
 * the CLI passes null and the step records that it was skipped.
 */

export type Revalidator = {
  label: string
  revalidateSite(): void | Promise<void>
}

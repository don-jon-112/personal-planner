/**
 * Archive flags on tasks and epics.
 * - `archived`: the item itself was archived
 * - `archivedWithEpic` (tasks only): hidden because its epic was archived; cleared when the epic is restored
 */
export function isActive(item: any): boolean {
  return !item?.archived && !item?.archivedWithEpic;
}

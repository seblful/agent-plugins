import type { OnScreen } from 'claude-code'

/** Whether the screen's top cuts the row. */
export function isCutAbove(seen: OnScreen | null | undefined): boolean {
  return !!seen && seen.first > 0
}

/** Whether the screen's end cuts the row. */
export function isCutBelow(seen: OnScreen | null | undefined): boolean {
  return !!seen && seen.last < seen.of - 1
}

import type { OnScreen } from 'claude-code'

import type { Dot, Span } from '../types'

/**
 * Which row on screen carries the dots' buttons. Claude Code scrolls the chat for a
 * click on a button in the chat, not on what floats over it, so a row holds them, and
 * it has to know where on the screen it stands.
 */
export class Carrier {
  id = ''
  isTopmost = false // its first row on screen is the screen's own; else its last is
  private seen = new Map<string, OnScreen>()
  private moved = new Set<string>() // the rows that changed place since `settle`
  private isOld = false // one of them was known before
  private isLeaving = false

  report(id: string, seen: OnScreen | null): void {
    const was = this.seen.get(id)
    // A row drawn again where it stood says nothing of a scroll
    if (seen ? was?.first === seen.first && was.last === seen.last && was.of === seen.of : !was) return
    this.isOld ||= was !== undefined
    this.moved.add(id)
    if (seen) this.seen.set(id, seen)
    else this.seen.delete(id)
  }

  /** A jump begins: the row that carries the dots may go without a report. */
  leave(): void {
    this.isLeaving = true
  }

  /** `topmost` is the message known to be the first on screen, if any is. */
  settle(topmost: string): void {
    if (this.moved.size === 0) return
    const moved = [...this.seen].filter(([id]) => this.moved.has(id))
    const cutAbove = moved.findLast(([, seen]) => seen.first > 0)?.[0]
    const cutBelow = moved.findLast(([, seen]) => seen.last < seen.of - 1)?.[0]
    // A jump leaves its rows without a report: new rows at the screen's edges, and no
    // old one moved, mean the old are all gone. A new row alone was added at the end
    const isElsewhere = !this.isOld && (cutAbove ?? cutBelow) !== undefined
    if (isElsewhere) this.seen = new Map(moved)
    // A row that grew or shrank further down moves nothing above it
    const isHeld = !isElsewhere && !this.isLeaving && (this.seen.get(this.id)?.first ?? 0) > 0
    const first = cutAbove ?? (isHeld ? this.id : this.seen.has(topmost) ? topmost : undefined)
    this.id = first ?? cutBelow ?? ''
    this.isTopmost = first !== undefined
    this.moved.clear()
    this.isOld = false
    this.isLeaving = false
  }

  /** Whether the row is on screen down to its last line. */
  isEnded(id: string): boolean {
    const seen = this.seen.get(id)
    return seen !== undefined && seen.last === seen.of - 1
  }

  clear(): void {
    this.id = ''
    this.isTopmost = false
    this.seen.clear()
    this.moved.clear()
    this.isOld = false
    this.isLeaving = false
  }
}

/** The dots that fit in so many rows, one to a row: those around the screen's own if not all do. */
export function fitting(dots: readonly Dot[], span: Span | null, rows: number): readonly Dot[] {
  if (dots.length <= rows) return dots
  const current = dots.findLastIndex(dot => dot.at <= (span?.first ?? Infinity))
  const from = Math.max(0, Math.min(dots.length - rows, current - Math.floor(rows / 2)))
  return dots.slice(from, from + Math.max(0, rows))
}

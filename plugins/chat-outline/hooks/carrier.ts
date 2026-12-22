import type { OnScreen } from 'claude-code'

import { isCutAbove, isCutBelow } from './cut'

/**
 * Which row on screen carries the dots' buttons. Claude Code scrolls the chat for a
 * click on a button in the chat, not on what floats over it, so a row holds them, and
 * it has to know where on the screen it stands: one the screen cuts does.
 */
export class Carrier {
  id = ''
  isTopmost = false // its first row on screen is the screen's own; else its last is
  isSure = false // the screen cuts it; else its place is a guess, and rows may stand above it
  private seen = new Map<string, OnScreen>()
  private moved = new Set<string>() // the rows that changed place since `settle`
  private isOld = false // one of them was known before
  private isLeaving = false
  private wasAtFoot = true
  private above = '' // the row cut at the top
  private below = '' // the row cut at the bottom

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

  /** `topmost` is the message thought to be the first on screen, if any is. */
  settle(topmost: string, isAtFoot: boolean): void {
    if (this.moved.size > 0) this.track(isAtFoot !== this.wasAtFoot)
    this.wasAtFoot = isAtFoot
    // The last row comes first: those under a row are painted over what it holds. At
    // its foot the chat has none cut below, though one may have gone without a report
    const last = isAtFoot ? '' : this.below
    this.id = last || this.above || (this.seen.has(topmost) ? topmost : '')
    this.isTopmost = last === '' || last === this.above
    this.isSure = (last || this.above) !== ''
  }

  private track(hasFlipped: boolean): void {
    const moved = [...this.seen].filter(([id]) => this.moved.has(id))
    const above = moved.findLast(([, seen]) => isCutAbove(seen))?.[0]
    const below = moved.findLast(([, seen]) => isCutBelow(seen))?.[0]
    // A far jump leaves its rows without a report: new rows alone, with one cut or the
    // foot reached or left, mean the old are all gone. Else a new row was just added
    const isElsewhere = !this.isOld && (hasFlipped || (above ?? below) !== undefined)
    if (isElsewhere) this.seen = new Map(moved)
    // A row that did not move is still cut where it was
    const isGone = isElsewhere || this.isLeaving
    this.above = above ?? (!isGone && isCutAbove(this.seen.get(this.above)) ? this.above : '')
    this.below = below ?? (!isGone && isCutBelow(this.seen.get(this.below)) ? this.below : '')
    this.moved.clear()
    this.isOld = false
    this.isLeaving = false
  }
}

import type { OnScreen } from 'claude-code'

import { isCutAbove, isCutBelow } from './cut'

export const SPINNER = 'Spinner' // the last thing in the chat while Claude works
const OUTPUT = 'CommandOutput ' // how the id of a command's output starts
const STARTING = 'placeholder' // the id of the row a prompt or a command has at first: it goes without a report

// What the band and the message rows tell of the chat
type View = {
  isAtFoot: boolean
  isWorking?: boolean
  endsInNotice?: boolean
  size?: string
  isEchoOnScreen?: boolean // a command's echo may be: its fill covers what is drawn above it
}

/**
 * Which row on screen carries the dots' buttons. Claude Code scrolls the chat for a
 * click on a button in the chat, not on what floats over it, so a row holds them, and
 * it has to know where on the screen it stands: one the screen cuts does, and at the
 * chat's foot the last one.
 */
export class Carrier {
  id = ''
  isTopmost = false // its first row on screen is the chat's own; else its last is
  isSure = false // the screen cuts it, or it is the chat's last; else rows may stand above it
  lowest = '' // the last row on screen
  isCovered = false // an echo's fill may lie over the underlay's dots
  private seen = new Map<string, OnScreen>() // from the top down, but for a row put in between
  private moved = new Set<string>() // the rows that changed place since `settle`
  private added = new Set<string>() // those of them not known before
  private hasRisen = false // the rows moved down the screen, so new ones come in above them
  private isLeaving = false
  private wasAtFoot = true
  private size = ''
  private above = '' // the row cut at the top
  private below = '' // the row cut at the bottom

  report(id: string, seen: OnScreen | null): void {
    if (id === STARTING) return
    const was = this.seen.get(id)
    // A row drawn again where it stood says nothing of a scroll
    if (seen ? was?.first === seen.first && was.last === seen.last && was.of === seen.of : !was) return
    if (was && seen && !this.added.has(id)) this.hasRisen = seen.first < was.first || seen.last < was.last
    this.moved.add(id)
    if (!was) this.added.add(id)
    if (seen) this.seen.set(id, seen)
    else this.seen.delete(id)
  }

  /** A jump begins: the row that carries the dots may go without a report. */
  leave(): void {
    this.isLeaving = true
  }

  /**
   * `topmost` is the message thought to be the first on screen: '' where the chat itself
   * starts there, undefined with none on screen. `size` is the window's.
   */
  settle(topmost: string | undefined, view: View): void {
    const { isAtFoot, isWorking = false, endsInNotice = false, size = this.size, isEchoOnScreen = false } = view
    if (this.moved.size > 0) this.track(isAtFoot !== this.wasAtFoot, size !== this.size || (this.hasRisen && !isAtFoot))
    this.wasAtFoot = isAtFoot
    this.size = size
    // The last row comes first: those under a row are painted over what it holds. At
    // its foot the chat has none cut below, though one may have gone without a report
    const below = isAtFoot ? '' : this.below
    const last = isAtFoot && isWorking ? SPINNER : below || ([...this.seen.keys()].at(-1) ?? '')
    // With none cut, a row no mod is told of may stand at the top. At the foot the last row
    // tells, unless Claude Code put a notice under it
    const isEndKnown = isAtFoot && (isWorking || !endsInNotice)
    const guess = !isEndKnown && this.seen.has(topmost ?? '') ? topmost : last
    this.isCovered = isEchoOnScreen || [...this.seen.keys()].some(id => id.startsWith(OUTPUT))
    this.lowest = last
    // An echo under the row cut at the top is painted over its dots, so the last row takes them.
    // Echoes under that one do not shift them: a box as tall as the chat never starts above it
    if (this.isCovered && !below && this.above && last !== this.above) {
      this.id = last
      this.isTopmost = false
      this.isSure = isEndKnown
      return
    }
    const cut = below || this.above
    this.id = cut || (topmost === '' ? '' : (guess ?? ''))
    this.isTopmost = this.id === (cut ? this.above : topmost)
    this.isSure = cut !== '' || isEndKnown
  }

  private track(hasFlipped: boolean, isFromTop: boolean): void {
    // A new row comes last, unless it came in at the top: cut there, scrolled in or shown by a larger window
    const isFirst = ([id, seen]: [string, OnScreen]) => this.added.has(id) && (isFromTop || isCutAbove(seen))
    const rows = [...this.seen]
    this.seen = new Map([...rows.filter(isFirst), ...rows.filter(row => !isFirst(row))])

    const moved = [...this.seen].filter(([id]) => this.moved.has(id))
    const above = moved.findLast(([, seen]) => isCutAbove(seen))?.[0]
    const below = moved.findLast(([, seen]) => isCutBelow(seen))?.[0]
    // A far jump leaves its rows without a report: new rows alone, with one cut or the
    // foot reached or left, mean the old are all gone. Else a new row was just added
    const isElsewhere = this.added.size === this.moved.size && (hasFlipped || (above ?? below) !== undefined)
    if (isElsewhere) this.seen = new Map(moved)
    // A row that did not move is still cut where it was
    const isGone = isElsewhere || this.isLeaving
    this.above = above ?? (!isGone && isCutAbove(this.seen.get(this.above)) ? this.above : '')
    this.below = below ?? (!isGone && isCutBelow(this.seen.get(this.below)) ? this.below : '')
    this.moved.clear()
    this.added.clear()
    this.hasRisen = false
    this.isLeaving = false
  }
}

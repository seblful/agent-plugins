import type { OnScreen } from 'claude-code'

import { isCutAbove, isCutBelow } from './cut'

export const SPINNER = 'Spinner' // the last thing in the chat while Claude works
const OUTPUT = 'CommandOutput ' // how the id of a command's output starts
const STARTING = 'placeholder' // the id of the row a prompt or a command has at first: it goes without a report
const HOLDERS = 3 // rows: one scroll seldom takes more off the screen

// What the band and the message rows tell of the chat
type View = {
  isAtFoot: boolean
  isWorking?: boolean
  size?: string
  isEchoOnScreen?: boolean // a command's echo may be: its fill covers what is drawn above it
  isVerbose?: boolean // every row is drawn in full, so none was clicked open
}

/**
 * Which rows on screen hold the dots' buttons. Claude Code scrolls the chat for a click
 * on a button in the chat, not on what floats over it, so rows hold them: the lowest, as
 * those under a row are painted over what it holds.
 */
export class Carrier {
  holders: string[] = [] // the lowest last; none in a chat shorter than the screen
  isCovered = false // a fill, an echo's or that of a row clicked open, may lie over the underlay's dots
  private seen = new Map<string, OnScreen>() // from the top down, but for a row put in between
  private opened = new Set<string>() // the rows drawn in full: one clicked open is filled as wide as the chat
  private moved = new Set<string>() // the rows that changed place since `settle`
  private added = new Set<string>() // those of them not known before
  private hasRisen = false // the rows moved down the screen, so new ones come in above them
  private isLeaving = false
  private wasAtFoot = true
  private size = ''
  private above = '' // the row cut at the top
  private below = '' // the row cut at the bottom

  report(id: string, seen: OnScreen | null, isOpened = false): void {
    if (id === STARTING) return
    if (isOpened) this.opened.add(id)
    else this.opened.delete(id)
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
  settle(topmost: string | undefined, { isAtFoot, isWorking = false, size = this.size, isEchoOnScreen = false, isVerbose = false }: View): void {
    if (this.moved.size > 0) this.track(isAtFoot !== this.wasAtFoot, size !== this.size || (this.hasRisen && !isAtFoot))
    this.wasAtFoot = isAtFoot
    this.size = size
    // At its foot the chat has no row cut below, though one may have gone without a report
    const below = isAtFoot ? '' : this.below
    const rows = [...this.seen.keys()]
    const lowest = isAtFoot && isWorking ? SPINNER : below || rows.at(-1)
    this.isCovered = isEchoOnScreen || rows.some(id => id.startsWith(OUTPUT) || (!isVerbose && this.opened.has(id)))
    if (!lowest || (!below && !this.above && topmost === '')) {
      this.holders = []
      return
    }
    // The row cut at the top holds them too, as the lowest may have gone without a report. Where the
    // rows draw the dots, so do those that will be the lowest, or the dots would blink as one leaves
    const next = this.isCovered ? rows.filter(id => id !== lowest).slice(1 - HOLDERS) : []
    this.holders = [...new Set([this.above, ...next, lowest])].filter(id => id !== '' && (id === lowest || this.seen.has(id)))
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

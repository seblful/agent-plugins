import type { EngineInterface } from 'claude-code'

import type { Trail } from './trail'

const DRAW_MS = 30 // for Claude Code to draw the rows about the one scrolled to
const TRIES = 10 // to get further than one row

/** What moves the chat, and waits for it to be drawn. */
export type Scroller = { scroll: EngineInterface['ui']['scroll']; sleep: (ms: number) => Promise<unknown> }

/** Brings a row of the chat to the top of the screen, one jump at a time. */
export class Jumper {
  private jumps = 0 // so far: a new one ends the one under way
  private drawn = new Set<string>() // the messages drawn so far, near the screen or not any more

  /** `onLeave` hears of each scroll before it is made. */
  constructor(
    private trail: Trail,
    private onLeave: () => void,
  ) {}

  /** A message was drawn. */
  note(rowId: string): void {
    this.drawn.add(rowId)
  }

  /** Ends the jump under way. */
  cancel(): void {
    this.jumps += 1
  }

  /** False if Claude Code does not find the row; true too where a later jump has taken over. */
  async to(by: Scroller, rowId: string): Promise<boolean> {
    this.jumps += 1
    const own = this.jumps // taken before the first wait: a jump that begins during it has another
    const isReached = await this.reach(by, rowId)
    return isReached || own !== this.jumps || this.climb(by, rowId, own)
  }

  /** Scrolls a row to the top of the chat, or to its end; false if Claude Code does not find it. */
  private async reach(by: Scroller, rowId: string, block: 'start' | 'end' = 'start'): Promise<boolean> {
    this.onLeave()
    const { deny } = await by.scroll({ to: { requestId: rowId }, block })
    if (!deny) this.trail.arrive(rowId)
    return !deny
  }

  /**
   * Claude Code finds a row from before a compaction only while it is drawn, on the screen or
   * near it. So the way there goes over the rows between, as far each time as one is found. With
   * none ahead it goes to the same row again: that has Claude Code draw what it left out.
   */
  private async climb(by: Scroller, rowId: string, own: number): Promise<boolean> {
    let at = ''
    let next = this.trail.startsTo(rowId)
    for (let tries = 0; tries < TRIES; tries += 1) {
      for (const id of next) {
        const isReached = await this.reach(by, id, id !== rowId && this.trail.isAbove(rowId, id) ? 'end' : 'start')
        if (own !== this.jumps) return true // a later jump has taken over
        if (!isReached) continue
        if (id === rowId) return true
        if (id !== at) tries = 0
        at = id
        break
      }
      if (!at) return false
      await by.sleep(DRAW_MS)
      if (own !== this.jumps) return true
      next = [...this.trail.ahead(this.drawn, at, rowId), at]
    }
    return false
  }
}

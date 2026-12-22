import type { SessionMessage } from 'claude-code'

import type { Dot, Span } from '../types'

const MAX_TEXT = 200 // characters; the pane cuts to its own width

// A skill's command leads with its message; `/compact` and its like with their name
const SKILL_COMMAND = /^<command-message>.*?<command-name>(.*?)<\/command-name>(?:\s*<command-args>(.*?)<\/command-args>)?/s
// What Claude Code writes under the user's role: `<bash-input>`, `<task-notification>`
const HARNESS_ROW = /^(<[a-z]+(-[a-z]+)+[\s>]|\[Request interrupted|This session is being continued from a previous conversation)/
const PASTE_TAG = /<\/?pasted_content\b[^>]*>/g

function promptText(row: SessionMessage): string {
  if (row.role !== 'user' || row.toolResults?.length) return ''
  const text = row.text.trim().replace(SKILL_COMMAND, '$1 $2')
  if (HARNESS_ROW.test(text)) return ''
  return [...text.replace(PASTE_TAG, ' ').replace(/\s+/g, ' ').trim()].slice(0, MAX_TEXT).join('')
}

/** The conversation's prompts, and which of its exchanges are on screen. */
export class Trail {
  dots: Dot[] = []
  private rows: string[] = []
  private places = new Map<string, { row: number; dot: number }>()
  private shown = new Set<string>() // the latest reported last
  private hidden = new Set<string>()

  load(messages: readonly SessionMessage[]): void {
    this.dots = []
    this.rows = []
    this.places.clear()
    for (const message of messages) {
      if (!message.uuid) continue
      const text = promptText(message)
      if (text) this.dots.push({ id: message.uuid, text })
      // Rows ahead of the first prompt count as its own
      this.places.set(message.uuid, { row: this.rows.length, dot: Math.max(0, this.dots.length - 1) })
      this.rows.push(message.uuid)
    }
  }

  has(rowId: string): boolean {
    return this.places.has(rowId)
  }

  report(rowId: string, isShown: boolean): void {
    this.shown.delete(rowId)
    this.hidden.delete(rowId)
    if (isShown) this.shown.add(rowId)
    else this.hidden.add(rowId)
  }

  clear(): void {
    this.load([])
    this.shown.clear()
    this.hidden.clear()
  }

  /** Null while no known row is on screen, as in a long run of tool calls. */
  span(): Span | null {
    const latest = this.places.get([...this.shown].findLast(id => this.places.has(id)) ?? '')
    if (!latest || this.dots.length === 0) return null
    const first = this.edge(latest.row, -1)
    const last = this.edge(latest.row, 1)
    for (const id of this.shown) {
      const place = this.places.get(id)
      if (place && (place.row < first || place.row > last)) this.shown.delete(id)
    }
    return { first: this.dotAt(first), last: this.dotAt(last) }
  }

  // A jump unmounts the rows it leaves without reporting them hidden, so what is
  // on screen ends at the first hidden row on either side of the latest report
  private edge(from: number, step: 1 | -1): number {
    let edge = from
    for (let row = from + step; row >= 0 && row < this.rows.length; row += step) {
      const id = this.rows[row] ?? ''
      if (this.hidden.has(id)) break
      if (this.shown.has(id)) edge = row
    }
    return edge
  }

  private dotAt(row: number): number {
    return this.places.get(this.rows[row] ?? '')?.dot ?? 0
  }
}

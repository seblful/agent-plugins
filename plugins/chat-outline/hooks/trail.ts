import type { OnScreen, SessionMessage } from 'claude-code'

import type { Dot, Span } from '../types'

const MAX_TEXT = 200 // characters; a label cuts to its own width

// A skill's command leads with its message; `/compact` and its like with their name
const SKILL_COMMAND = /^<command-message>.*?<command-name>(.*?)<\/command-name>(?:\s*<command-args>(.*?)<\/command-args>)?/s
// What Claude Code writes under the user's role: `<bash-input>`, `<task-notification>`
const HARNESS_ROW = /^(<[a-z]+(-[a-z]+)+[\s>]|\[Request interrupted|This session is being continued from a previous conversation)/
const PASTE_TAG = /<\/?pasted_content\b[^>]*>/g

function promptText(row: SessionMessage): string {
  if (row.role !== 'user' || row.toolResults?.length) return ''
  const text = row.text.trim().replace(SKILL_COMMAND, '$1 $2')
  if (HARNESS_ROW.test(text)) return ''
  return text.replace(PASTE_TAG, ' ').replace(/\s+/g, ' ').trim()
}

/** The conversation's prompts, and which of its exchanges are on screen. */
export class Trail {
  dots: Dot[] = []
  private texts: string[] = [] // each prompt whole, in lower case, to search in
  private rows: string[] = []
  private places = new Map<string, { row: number; dot: number }>()
  private shown = new Set<string>() // the latest reported last
  private hidden = new Set<string>()
  private cutAbove = new Set<string>() // shown, but for its top
  private cutBelow = new Set<string>() // shown, but for its end

  load(messages: readonly SessionMessage[]): void {
    this.dots = []
    this.texts = []
    this.rows = []
    this.places.clear()
    for (const message of messages) {
      if (!message.uuid) continue
      const text = promptText(message)
      const dot = this.dots.at(-1)
      if (text) {
        const start = [...text].slice(0, MAX_TEXT).join('')
        this.dots.push({ id: message.uuid, text: start, answer: null, at: this.dots.length })
        this.texts.push(text.toLowerCase())
      } else if (dot && message.role === 'assistant' && message.text.trim()) {
        dot.answer = message.uuid
      }
      // Rows ahead of the first prompt count as its own
      this.places.set(message.uuid, { row: this.rows.length, dot: Math.max(0, this.dots.length - 1) })
      this.rows.push(message.uuid)
    }
  }

  has(rowId: string): boolean {
    return this.places.has(rowId)
  }

  /** The dots whose prompt holds the text, in any case; all of them for ''. */
  matching(search: string): Dot[] {
    const wanted = search.toLowerCase()
    return this.dots.filter(dot => this.texts[dot.at]?.includes(wanted))
  }

  isShown(rowId: string): boolean {
    return this.shown.has(rowId)
  }

  /** The nearest of these dots above (-1) or below (1) the top of the screen. */
  nearest(dots: readonly Dot[], way: 1 | -1, top: number): Dot | undefined {
    if (way === 1) return dots.find(dot => dot.at > top)
    // Part way down an exchange, the nearest prompt above is its own
    const isOwnAbove = !this.shown.has(this.dots[top]?.id ?? '')
    return dots.findLast(dot => dot.at < top || (isOwnAbove && dot.at === top))
  }

  report(rowId: string, seen: OnScreen | null): void {
    this.shown.delete(rowId)
    this.hidden.delete(rowId)
    this.cutAbove.delete(rowId)
    this.cutBelow.delete(rowId)
    if (seen) this.shown.add(rowId)
    else this.hidden.add(rowId)
    if (seen && seen.first > 0) this.cutAbove.add(rowId)
    if (seen && seen.last < seen.of - 1) this.cutBelow.add(rowId)
  }

  /** A jump landed on this row: a skill command's never reports itself. */
  arrive(rowId: string): void {
    this.hidden.delete(rowId)
    this.shown.delete(rowId)
    this.shown.add(rowId)
  }

  clear(): void {
    this.load([])
    this.shown.clear()
    this.hidden.clear()
    this.cutAbove.clear()
    this.cutBelow.clear()
  }

  /** The topmost message on screen: '' for none, and for the chat's first, which has the banner above it. */
  top(): string {
    const latest = this.latest()
    const top = latest === undefined ? 0 : this.edge(latest, -1)
    return top > 0 ? (this.rows[top] ?? '') : ''
  }

  /** The chat's last message, '' for none. */
  end(): string {
    return this.rows.at(-1) ?? ''
  }

  /** Null while no known row is on screen, as in a long run of tool calls. */
  span(): Span | null {
    const latest = this.latest()
    if (latest === undefined || this.dots.length === 0) return null
    const first = this.edge(latest, -1)
    const last = this.edge(latest, 1)
    for (const id of this.shown) {
      const place = this.places.get(id)
      if (place && (place.row < first || place.row > last)) this.shown.delete(id)
    }
    return { first: this.dotAt(first), last: this.dotAt(last) }
  }

  private latest(): number | undefined {
    return this.places.get([...this.shown].findLast(id => this.places.has(id)) ?? '')?.row
  }

  // A jump unmounts the rows it leaves without reporting them hidden, so what is on
  // screen ends at the first row hidden or cut on either side of the latest report
  private edge(from: number, step: 1 | -1): number {
    let edge = from
    const cut = step === -1 ? this.cutAbove : this.cutBelow
    for (let row = from + step; row >= 0 && row < this.rows.length; row += step) {
      const id = this.rows[row] ?? ''
      if (this.hidden.has(id) || cut.has(this.rows[edge] ?? '')) break
      if (this.shown.has(id)) edge = row
    }
    return edge
  }

  private dotAt(row: number): number {
    return this.places.get(this.rows[row] ?? '')?.dot ?? 0
  }
}

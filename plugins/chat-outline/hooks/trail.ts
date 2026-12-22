import type { OnScreen } from 'claude-code'

import type { Dot, Span } from '../types'
import { isCutAbove, isCutBelow } from './cut'
import type { History, Message } from './history'

const MAX_TEXT = 200 // characters; a label cuts to its own width
const STRIDE = 40 // rows: those further off are seldom still drawn

// A skill's command leads with its message; `/compact` and its like with their name
const SKILL_COMMAND = /^<command-message>.*?<command-name>(.*?)<\/command-name>(?:\s*<command-args>(.*?)<\/command-args>)?/s
// What Claude Code writes under the user's role: `<bash-input>`, `<task-notification>`
const HARNESS_ROW = /^(<[a-z]+(-[a-z]+)+[\s>]|\[Request interrupted|This session is being continued from a previous conversation)/
// Drawn with a fill as wide as the chat, and no mod is told of it: a command's, a skill's, a shell line's
const ECHO = /^<(command-name|command-message|bash-input)>/
const PASTE_TAG = /<\/?pasted_content\b[^>]*>/g

function promptText(row: Omit<Message, 'uuid'>): string {
  if (row.role !== 'user' || row.toolResults?.length) return ''
  const text = row.text.trim().replace(SKILL_COMMAND, '$1 $2')
  if (HARNESS_ROW.test(text)) return ''
  return text.replace(PASTE_TAG, ' ').replace(/\s+/g, ' ').trim()
}

/** A text's start as one line, without its Markdown marks. */
function opening(text: string): string {
  const line = text.replace(/^[\s#>*-]+|\*\*|`/g, '').replace(/\s+/g, ' ').trim()
  return [...line].slice(0, MAX_TEXT).join('')
}

/** The conversation's prompts, and which of its exchanges are on screen. */
export class Trail {
  dots: Dot[] = []
  visited = '' // the prompt last jumped to: a click on its dot goes on to the answer
  private texts: string[] = [] // each prompt whole, in lower case, to search in
  private rows: string[] = []
  private echoes = new Set<number>() // the rows that are the echo of a command
  private silent = new Set<number>() // those that never report: echoes, tool calls and their results
  private listed: readonly Message[] = []
  private older: readonly Message[] = [] // from before the first one listed
  // Prompts sent while Claude worked, which the message list leaves out, each with
  // the message it came after
  private late = new Map<string, { text: string; after: string }>()
  private places = new Map<string, { row: number; dot: number }>()
  private seen = new Map<string, OnScreen | null>() // the latest reported last, null for hidden
  private last: Span | null = null

  load(messages: readonly Message[]): void {
    this.listed = messages.filter(message => message.uuid)
    for (const { uuid } of this.listed) this.late.delete(uuid ?? '')
    this.build()
  }

  /** Adds what the message list leaves out of the chat. */
  recall(history: History): void {
    const listed = new Set(this.listed.map(({ uuid }) => uuid))
    const older: Message[] = []
    let after = ''
    for (const message of history.chat(this.listed)) {
      const { uuid = '' } = message
      const text = promptText(message)
      if (listed.has(uuid)) after = uuid
      else if (!after) older.push(message)
      else if (text) this.late.set(uuid, { text, after })
    }
    this.older = older
    this.build()
  }

  private build(): void {
    this.dots = []
    this.texts = []
    this.rows = []
    this.echoes.clear()
    this.silent.clear()
    this.places.clear()
    for (const message of this.older) this.addMessage(message)
    this.addLate('')
    for (const message of this.listed) {
      this.addMessage(message)
      this.addLate(message.uuid ?? '')
    }
  }

  private addMessage(message: Message): void {
    const id = message.uuid ?? ''
    const dot = this.dots.at(-1)
    const prompt = promptText(message)
    const isAnswer = message.role === 'assistant' && message.text.trim() !== ''
    const isEcho = message.role === 'user' && ECHO.test(message.text.trim())
    if (isEcho) this.echoes.add(this.rows.length)
    if (isEcho || (!prompt && !isAnswer)) this.silent.add(this.rows.length)
    if (dot && isAnswer) {
      dot.answer = id
      dot.reply = opening(message.text)
    }
    this.add(id, prompt)
  }

  /** Forgets what is on screen and what was added, and gives up the placed prompts: another conversation may not hold them. */
  clear(): Map<string, string> {
    const released = new Map([...this.late].map(([id, { text }]) => [id, text]))
    this.late.clear()
    this.older = []
    this.seen.clear()
    this.last = null
    this.visited = ''
    return released
  }

  /** Adds a prompt the message list leaves out, ahead of the message `next`, '' for the end. */
  place(id: string, text: string, next: string): boolean {
    const at = next ? this.listed.findIndex(message => message.uuid === next) : this.listed.length
    const prompt = promptText({ role: 'user', text })
    if (at === -1 || !prompt) return false
    this.late.set(id, { text: prompt, after: this.listed[at - 1]?.uuid ?? '' })
    this.build()
    return true
  }

  private addLate(after: string): void {
    for (const [id, prompt] of this.late) if (prompt.after === after) this.add(id, prompt.text)
  }

  private add(id: string, text: string): void {
    if (text) {
      const start = [...text].slice(0, MAX_TEXT).join('')
      this.dots.push({ id, text: start, answer: null, reply: '', at: this.dots.length })
      this.texts.push(text.toLowerCase())
    }
    // Rows ahead of the first prompt count as its own
    this.places.set(id, { row: this.rows.length, dot: Math.max(0, this.dots.length - 1) })
    this.rows.push(id)
  }

  has(rowId: string): boolean {
    return this.places.has(rowId)
  }

  /** The rows a way to this older one can set out from, the closest first: the topmost on screen, and all that are listed. */
  startsTo(rowId: string): string[] {
    const latest = this.latest()
    const top = latest === undefined ? undefined : this.rows[this.edge(latest, -1)]
    const starts = this.listed.map(({ uuid = '' }) => uuid)
    if (top) starts.push(top)
    const distance = (id: string) => Math.abs(this.rowOf(id) - this.rowOf(rowId))
    return starts.sort((a, b) => distance(a) - distance(b))
  }

  /** The next few of these rows on the way from one to the other, the furthest first. */
  ahead(rowIds: ReadonlySet<string>, from: string, to: string): string[] {
    const start = this.rowOf(from)
    const end = this.rowOf(to)
    const between = start < end ? this.rows.slice(start + 1, end + 1) : this.rows.slice(end, start).reverse()
    return between.filter(id => rowIds.has(id)).slice(0, STRIDE).reverse()
  }

  isAbove(rowId: string, other: string): boolean {
    return this.rowOf(rowId) < this.rowOf(other)
  }

  private rowOf(id: string): number {
    return this.places.get(id)?.row ?? 0
  }

  /** The dots whose prompt holds the text, in any case; all of them for ''. */
  matching(search: string): Dot[] {
    const wanted = search.toLowerCase()
    return this.dots.filter(dot => this.texts[dot.at]?.includes(wanted))
  }

  /** Counts a click on this dot, and says where it goes: to its prompt, and from there to Claude's answer. */
  click(dot: Dot): string {
    const isAgain = this.visited === dot.id && this.isShown(dot.id)
    this.visited = isAgain ? '' : dot.id
    return (isAgain && dot.answer) || dot.id
  }

  /** The nearest of these dots above or below the top of the screen. */
  nearest(dots: readonly Dot[], way: 'up' | 'down'): Dot | undefined {
    const top = this.settle()?.first ?? this.dots.length
    if (way === 'down') return dots.find(dot => dot.at > top)
    // Part way down an exchange, the nearest prompt above is its own
    const isOwnAbove = !this.isShown(this.dots[top]?.id ?? '')
    return dots.findLast(dot => dot.at < top || (isOwnAbove && dot.at === top))
  }

  report(rowId: string, seen: OnScreen | null): void {
    this.seen.delete(rowId) // to go last
    this.seen.set(rowId, seen)
  }

  /** A jump landed on this row: a skill command's never reports itself. */
  arrive(rowId: string): void {
    this.report(rowId, this.seen.get(rowId) ?? { first: 0, last: 0, of: 1 })
  }

  /** The topmost message on screen, if any is: '' for the chat's first prompt, which has the banner above it. */
  top(): string | undefined {
    const latest = this.latest()
    if (latest === undefined) return undefined
    const first = this.rowOf(this.dots[0]?.id ?? '')
    const top = this.edge(latest, -1)
    return top > first ? (this.rows[top] ?? '') : ''
  }

  /**
   * The first and last exchange on screen, once the rows a jump left behind are dropped;
   * the ones last known while no message is on screen, as in a long run of tool calls.
   */
  settle(): Span | null {
    const latest = this.latest()
    if (latest === undefined || this.dots.length === 0) return this.last
    const first = this.edge(latest, -1)
    const last = this.edge(latest, 1)
    for (const [id, seen] of this.seen) {
      const place = this.places.get(id)
      if (seen && place && (place.row < first || place.row > last)) this.seen.delete(id)
    }
    this.last = { first: this.dotAt(first), last: this.dotAt(last) }
    return this.last
  }

  /** Whether a command's echo may be on screen: none reports, so the rows around it tell. */
  isEchoOnScreen(): boolean {
    const latest = this.latest()
    if (latest === undefined) return this.echoes.size > 0
    const first = this.edge(latest, -1)
    const last = this.edge(latest, 1)
    for (let row = first; row <= last; row++) if (this.echoes.has(row)) return true
    const isCut = (row: number, isCutThere: typeof isCutAbove) => isCutThere(this.seen.get(this.rows[row] ?? ''))
    return (!isCut(first, isCutAbove) && this.isEchoNext(first, -1)) || (!isCut(last, isCutBelow) && this.isEchoNext(last, 1))
  }

  /** Whether an echo comes next to this row, ahead of the next one that reports. */
  private isEchoNext(from: number, step: 1 | -1): boolean {
    for (let row = from + step; this.silent.has(row); row += step) if (this.echoes.has(row)) return true
    return false
  }

  private isShown(rowId: string): boolean {
    return !!this.seen.get(rowId)
  }

  private latest(): number | undefined {
    const latest = [...this.seen].findLast(([id, seen]) => seen && this.places.has(id))
    return this.places.get(latest?.[0] ?? '')?.row
  }

  // A jump unmounts the rows it leaves without reporting them hidden, so what is on
  // screen ends, on either side of the latest report, at the first row hidden, the
  // first one cut, and ahead of one cut on the side it would go on from: that one is gone
  private edge(from: number, step: 1 | -1): number {
    let edge = from
    const [isLast, isGone] = step === -1 ? [isCutAbove, isCutBelow] : [isCutBelow, isCutAbove]
    for (let row = from + step; row >= 0 && row < this.rows.length; row += step) {
      const seen = this.seen.get(this.rows[row] ?? '')
      if (seen === null || isGone(seen) || isLast(this.seen.get(this.rows[edge] ?? ''))) break
      if (seen) edge = row
    }
    return edge
  }

  private dotAt(row: number): number {
    return this.places.get(this.rows[row] ?? '')?.dot ?? 0
  }
}

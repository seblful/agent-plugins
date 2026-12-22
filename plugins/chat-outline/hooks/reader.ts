import type { SessionMessage } from 'claude-code'

import { History } from './history'
import type { Trail } from './trail'

const PLACINGS = 3 // tries to find where a late prompt stands
const MAX_ROWS = 4096 // the most `$.session.messages` returns
const PIECE = 2 ** 21 // bytes of the transcript to a read, which may answer with twice as many

/** Where the chat is read from. */
export type Source = {
  messages: (which: { last: number } | { after: string }) => Promise<SessionMessage[] | { deny: string }>
  transcript: () => Promise<{ size: number; read: (offset: number, length: number) => Promise<string> }>
}

/** Keeps the trail in step with the session: its message list, and what only its transcript holds. */
export class Reader {
  revision = 0 // of the trail: it grows with each change made here
  endsInNotice = false // the chat does, as its transcript was last read
  private isStale = false // the message list has grown
  private head = '' // its first row: all before it is read from the transcript
  private reads = 0 // of the message list, so far
  private oldest = 0 // the first of them whose answer still counts: one may come after a later one's
  private recalls = 0 // so far: a new one ends the one under way
  private asked = new Set<string>()
  // Prompts drawn in the chat, perhaps not in the message list
  private unplaced = new Map<string, { text: string; tries: number }>()

  constructor(private trail: Trail) {}

  /** A message was drawn; `prompt` is its text, if a person sent it. */
  note(rowId: string, prompt?: string): void {
    // Not in the last read: a new message, or one from before a compaction, which never
    // comes. Asked for once
    if (this.trail.has(rowId) || this.asked.has(rowId)) return
    this.asked.add(rowId)
    this.isStale = true
    if (prompt !== undefined) this.unplaced.set(rowId, { text: prompt, tries: 0 })
  }

  /** The message list has grown by what no row tells of: a command's echo. */
  grow(): void {
    this.isStale = true
  }

  /** Another conversation has come, or the same one changed. */
  restart(): void {
    this.asked.clear()
    this.head = ''
    this.oldest = this.reads + 1
    this.recalls += 1
    for (const [id, text] of this.trail.clear()) this.unplaced.set(id, { text, tries: 0 })
    this.isStale = true
  }

  /** Reads the message list, if it has grown; true if the transcript is to be read next, with `recall`. */
  async refresh({ messages }: Source): Promise<boolean> {
    if (!this.isStale) return false
    this.isStale = false
    this.reads += 1
    const own = this.reads
    let isRecallDue = false
    try {
      const rows = await messages({ last: MAX_ROWS })
      if (own < this.oldest) return false
      this.oldest = own
      this.trail.load(Array.isArray(rows) ? rows : [])
      this.revision += 1
      const first = (Array.isArray(rows) && rows[0]?.uuid) || ''
      isRecallDue = first !== '' && first !== this.head
      this.head = first
      if (isRecallDue) this.recalls += 1
      for (const [id, prompt] of this.unplaced) {
        const later = this.trail.has(id) ? undefined : await messages({ after: id })
        if (own < this.oldest) return isRecallDue
        const isPlaced = this.trail.has(id) || (Array.isArray(later) && this.trail.place(id, prompt.text, later[0]?.uuid ?? ''))
        if (isPlaced) this.revision += 1 // the dots may have been saved during the wait
        // Refused for a moment, or for good: a row still waiting, one behind a compaction
        prompt.tries += 1
        if (isPlaced || prompt.tries === PLACINGS) this.unplaced.delete(id)
      }
    } catch {
      this.isStale = true // No session is bound yet; the next row drawn tries again
    }
    return isRecallDue
  }

  /**
   * Reads the transcript for the prompts the message list leaves out; true if the trail took
   * them. Without a transcript the chat goes without them.
   */
  async recall({ transcript }: Source): Promise<boolean> {
    const own = this.recalls
    const history = new History()
    try {
      const { size, read } = await transcript()
      for (let offset = 0; offset < size; offset += PIECE) history.add(await read(offset, PIECE))
    } catch {
      return false
    }
    if (own !== this.recalls) return false // another conversation has come
    this.trail.recall(history)
    this.endsInNotice = history.endsInNotice
    this.revision += 1
    return true
  }
}

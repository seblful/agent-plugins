import type { SessionMessage } from 'claude-code'

/** What the dots need of a message, listed or read from the transcript. */
export type Message = Pick<SessionMessage, 'uuid' | 'role' | 'text' | 'toolResults'>

type Content = string | readonly { text?: string }[]

// The fields read of a transcript's line, any of which its Claude Code may not have written
type Line = {
  type?: string
  subtype?: string
  uuid?: string
  parentUuid?: string | null
  logicalParentUuid?: string | null // across a compaction, where the other is null
  isSidechain?: boolean
  isMeta?: boolean
  message?: { role?: string; content?: Content }
  attachment?: { type?: string; prompt?: Content; origin?: { kind?: string } }
}

export const NOTICE = 'informational' // the kind of system line that no mod is told of when it is drawn

// The rest are logs, some under the id of the message they are about
const CHAT_LINES = new Set(['user', 'assistant', 'system', 'attachment'])

function textOf(content: Content = ''): string {
  if (typeof content === 'string') return content
  return content.flatMap(({ text }) => text ?? []).join('\n')
}

function messageOf({ uuid = '', isMeta, message, attachment }: Line): Message | null {
  // A prompt sent while Claude worked
  if (attachment?.type === 'queued_command' && attachment.origin?.kind === 'human') {
    return { uuid, role: 'user', text: textOf(attachment.prompt) }
  }
  if (isMeta || !message) return null
  return { uuid, role: message.role === 'assistant' ? 'assistant' : 'user', text: textOf(message.content) }
}

/**
 * A chat as its transcript file keeps it. A resumed chat shows what came before its last
 * compaction, and the prompts sent while Claude worked: the message list has neither.
 */
export class History {
  endsInNotice = false
  // `before` is the line ahead of it in the file: some parents were never written
  private entries = new Map<string, { parent: string; before: string; message: Message | null }>()
  private latest = ''
  private cut = '' // the line the last piece ends in

  /** Takes the file's next piece, which may end anywhere. */
  add(piece: string): void {
    const lines = (this.cut + piece).split('\n')
    this.cut = lines.pop() ?? ''
    for (const line of lines) this.read(line)
  }

  /** The chat up to the latest of these messages the file holds, without what a rewind took out. */
  chat(listed: readonly Message[]): Message[] {
    const chat: Message[] = []
    let id = listed.findLast(({ uuid = '' }) => this.entries.has(uuid))?.uuid ?? ''
    for (let entry = this.entries.get(id); entry; entry = this.entries.get(id)) {
      this.entries.delete(id) // each once, whatever the file says
      if (entry.message) chat.push(entry.message)
      id = this.entries.has(entry.parent) ? entry.parent : entry.parent && entry.before
    }
    return chat.reverse()
  }

  private read(text: string): void {
    let line: Line
    try {
      line = JSON.parse(text)
    } catch {
      return // blank, or half written
    }
    if (!line?.uuid || line.isSidechain || !CHAT_LINES.has(line.type ?? '')) return
    if (line.type !== 'attachment') this.endsInNotice = line.subtype === NOTICE
    const parent = line.parentUuid ?? line.logicalParentUuid ?? ''
    this.entries.set(line.uuid, { parent, before: this.latest, message: messageOf(line) })
    this.latest = line.uuid
  }
}

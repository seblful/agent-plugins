import type { SessionMessage } from 'claude-code'

import { History } from '../hooks/history'

export const WHOLE = { first: 0, last: 9, of: 10 }
export const TOP_CUT = { first: 4, last: 9, of: 10 }
export const END_CUT = { first: 0, last: 5, of: 10 }

export function row(uuid: string, role: 'user' | 'assistant', text: string, more: Partial<SessionMessage> = {}): SessionMessage {
  return { uuid, role, text, toolUses: [], ...more }
}

export const CHAT = [
  row('u1', 'user', 'first  prompt\nwith two lines'),
  row('a1', 'assistant', 'reply one'),
  row('u2', 'user', 'second prompt'),
  row('a2', 'assistant', 'reply two'),
  row('u3', 'user', 'third prompt'),
  row('a3', 'assistant', 'reply three'),
]

/** What Claude Code keeps of a command a person ran. */
export const echo = (uuid: string) => row(uuid, 'user', '<command-name>/plugin</command-name>\n<command-message>plugin</command-message>')

/** A line of the transcript; those after it name it as their parent. */
export function line(type: 'user' | 'assistant', uuid: string, parentUuid: string | null, content: unknown, more = {}) {
  return { type, uuid, parentUuid, message: { role: type, content }, ...more }
}

export const text = (...texts: string[]) => texts.map(each => ({ type: 'text', text: each }))

// Two exchanges, a compaction, and the chat from its summary on: the message list has the last three alone
export const COMPACTED: readonly ({ uuid: string } & Record<string, unknown>)[] = [
  line('user', 'u1', null, 'first prompt'),
  { type: 'api-request', uuid: 'u1', parentUuid: null },
  line('assistant', 'a1', 'u1', text('reply', 'one')),
  line('user', 'rewound', 'a1', 'taken back'),
  line('user', 'side', 'a1', "a subagent's", { isSidechain: true }),
  line('user', 'u2', 'a1', text('second prompt')),
  line('user', 'meta', 'u2', 'not for the person', { isMeta: true }),
  line('assistant', 'a2', 'meta', text('reply two')),
  { type: 'system', subtype: 'compact_boundary', uuid: 'cut', parentUuid: null, logicalParentUuid: 'a2' },
  line('user', 'sum', 'cut', 'This session is being continued from a previous conversation that ran out of context.'),
  line('user', 'u3', 'sum', 'third prompt'),
  { type: 'attachment', uuid: 'late', parentUuid: 'u3', attachment: { type: 'queued_command', prompt: text('and this'), origin: { kind: 'human' } } },
  { type: 'attachment', uuid: 'task', parentUuid: 'late', attachment: { type: 'queued_command', prompt: 'a task ended', origin: { kind: 'task' } } },
  line('assistant', 'a3', 'task', text('reply three')),
]
export const LISTED = [row('sum', 'user', 'This session is being continued from a previous conversation'), ...CHAT.slice(4)]

export const fileOf = (lines: readonly object[]) => `${lines.map(each => JSON.stringify(each)).join('\n')}\n`

export function historyOf(lines: readonly object[], size = Infinity): History {
  const history = new History()
  const written = fileOf(lines)
  for (let start = 0; start < written.length; start += size) history.add(written.slice(start, start + size))
  return history
}

export const idsOf = (messages: readonly { uuid?: string }[]) => messages.map(({ uuid }) => uuid)

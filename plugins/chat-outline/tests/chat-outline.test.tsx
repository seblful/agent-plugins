import type { OnScreen, SessionMessage } from 'claude-code'
import type { TestBody } from 'claude-code/testing'
import { expect, mock, test } from 'claude-code/testing'

import { Carrier } from '../hooks/carrier'
import { columnOf, grouped, openFrom } from '../hooks/column'
import { History } from '../hooks/history'
import { Trail } from '../hooks/trail'
import type { Dot } from '../types'

type On = Parameters<typeof mock.clock>[0]
type Kit = Parameters<TestBody>[0]

const SETTLED = 100 // past the wait the mod groups redraws by
const WINDOW = { columns: 150, rows: 18 } // `band($, 1)` leaves the chat 10 rows of it
const SITE = { plugin: 'chat-outline', surface: 'terminal' } as const

const WHOLE = { first: 0, last: 9, of: 10 }
const TOP_CUT = { first: 4, last: 9, of: 10 }
const END_CUT = { first: 0, last: 5, of: 10 }

function row(uuid: string, role: 'user' | 'assistant', text: string, more: Partial<SessionMessage> = {}): SessionMessage {
  return { uuid, role, text, toolUses: [], ...more }
}

const CHAT = [
  row('u1', 'user', 'first  prompt\nwith two lines'),
  row('a1', 'assistant', 'reply one'),
  row('u2', 'user', 'second prompt'),
  row('a2', 'assistant', 'reply two'),
  row('u3', 'user', 'third prompt'),
  row('a3', 'assistant', 'reply three'),
]

type World = {
  stored?: Record<string, unknown>
  after?: (id: string) => SessionMessage[] | undefined // the messages that follow a row
  delay?: number // how long the message list takes
  transcript?: () => string // the session's file
}

/** Stands for the engine beneath the mod, and records what the mod asks of it. */
function engine(on: On, chat = () => CHAT, { stored = {}, after = () => undefined, delay = 0, transcript }: World = {}) {
  const asked = { reads: 0, places: 0 }
  const clock = mock.clock(on)
  mock.store(on, stored)
  on('session.messages', async (_, e) => {
    if (delay > 0) await clock.sleep(delay)
    if (e.after === undefined) asked.reads += 1
    else asked.places += 1
    if (e.after !== undefined) return { value: after(e.after) ?? { deny: `no row ${e.after}` } }
    return { value: chat() }
  })
  if (transcript) {
    on('session.info', () => ({ value: { transcriptPath: '/t.jsonl' } }))
    on('fs.stat', () => ({ value: { kind: 'file', size: transcript().length, mtimeMs: 0, isLink: false } }))
    on('fs.read', (_, e) => ({ value: transcript().slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? Infinity)) }))
  }
  on('command.register', () => ({ value: { command: 'outline' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  // The kit binds no session: a refusal is all it lets a test answer
  on('session.load', () => ({ skip: 'the kit has one session' }))
  on('ui.render', { component: 'Underlay' }, () => ({ type: 'Box', props: {}, children: [] }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }))
  on('ui.render', { component: 'AbovePromptList' }, () => ({ type: 'engine', ref: 0 }))
  return { asked, clock }
}

const COMMAND = { command: 'outline', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 150 } } as const

const VIEW = { isFullscreen: true, isExpanded: false }

function mount($: Kit, requestId: string, onScreen: OnScreen | null, { isFullscreen, isExpanded } = VIEW) {
  const site = { ...SITE, requestId, viewport: { ...WINDOW, isFullscreen } } as const
  if (requestId.startsWith('u')) {
    const kind = requestId === 'u-peer' ? 'unclassified' : 'composer'
    const props = { text: requestId, origin: { kind }, isExpanded, onScreen } as const
    return $.ui.mount({ ...site, component: 'UserMessage', props })
  }
  if (requestId.startsWith('a')) {
    return $.ui.mount({ ...site, component: 'AssistantMessage', props: { text: requestId, isFirstOfReply: true, onScreen } })
  }
  return $.ui.mount({ ...site, component: 'InfoNotice', props: { text: requestId, command: null, onScreen } })
}

/** Draws chat rows as the surface does: on screen, or outside it (null). */
async function draw($: Kit, rows: Record<string, OnScreen | null>, view = VIEW) {
  for (const [requestId, onScreen] of Object.entries(rows)) {
    const ui = await mount($, requestId, onScreen, view)
    await ui.unmount()
  }
}

/** Draws the band above the prompt, which tells how tall the chat is: 9 rows and `maxRows`. */
async function band($: Kit, maxRows: number, view: { agentId?: string; isScrolledBack?: boolean } = {}, isWorking = false) {
  const scroll = { offset: 0, bodyRows: maxRows }
  const props = { hasSurvey: false, isCollapsed: false, isWorking, maxRows, bodyColumns: 145, scroll, view }
  const ui = await $.ui.mount({ ...SITE, component: 'AbovePrompt', requestId: 'band', viewport: { ...WINDOW, isFullscreen: true }, props })
  await ui.unmount()
}

/** Draws the band's list: another mod's row in it, or none. */
async function bandList($: Kit, isTaken: boolean, surface: 'terminal' | 'desktop' = 'terminal') {
  const rows = isTaken ? [{ plugin: 'other', tree: { type: 'Text' as const, props: {}, children: ['a row'] } }] : []
  const scroll = { offset: 0, bodyRows: 1 }
  const props = { rows, hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 1, bodyColumns: 145, scroll, view: {} }
  const ui = await $.ui.mount({ ...SITE, surface, component: 'AbovePromptList', requestId: 'band', viewport: { ...WINDOW, isFullscreen: true }, props })
  await ui.unmount()
}

const FOOT = {}
const SCROLLED = { isScrolledBack: true }

/** What is drawn at rest: the dots' glyphs, and where. */
async function underlay($: Kit, rows = WINDOW.rows) {
  const ui = await $.ui.mount({
    ...SITE,
    component: 'Underlay',
    requestId: 'site:underlay',
    viewport: { ...WINDOW, isFullscreen: true },
    props: { ...WINDOW, rows, isWorking: false, view: {} },
  })
  const box = (await ui.findAll({ type: 'Box' })).find(({ props }) => props.position === 'absolute')
  const found = await ui.findAll({ type: 'Text' })
  await ui.unmount()
  return { top: box?.props.top, left: box?.props.left, glyphs: found.map(({ text }) => text).join('') }
}

/** The dots at rest from the top down: ● on screen, ○ not, ⋮ a group; '' for none. */
async function resting($: Kit): Promise<string> {
  return (await underlay($)).glyphs
}

/** What a click finds on this row: a button per dot, the chat row the first is on, and where from this row the chat is. */
async function buttons($: Kit, rowId: string, onScreen: OnScreen) {
  const ui = await mount($, rowId, onScreen)
  const chat = await ui.find({ key: 'chat' })
  const strip = await ui.find({ key: 'dots' })
  const found = await ui.findAll({ type: 'Button' })
  await ui.unmount()
  const labels = found.filter(({ props }) => !String(props.key).startsWith('empty-')).map(({ props }) => props.label)
  return { chat: { top: chat?.props.top, bottom: chat?.props.bottom }, top: strip?.props.top, labels }
}

/** Whether the row's buttons are blank until the pointer is on them. */
async function areWaiting($: Kit, rowId: string, onScreen: OnScreen) {
  const ui = await mount($, rowId, onScreen)
  const strip = await ui.find({ key: 'dots' })
  await ui.unmount()
  return JSON.stringify(strip).includes('"display":"none"')
}

// The kit has no transcript to scroll and refuses `$.ui.scroll`: a test sees that a
// jump is asked for, and only a live session where it lands
const NO_SCROLL = 'no implementation for ui.scroll'

// So `/outline <text>` ends at its jump, and the kit calls a hook that failed a missing one
const NO_JUMP = 'no implementation for command.run'

/** Refuses the next state writes, as Claude Code does while it draws a row. */
function refuseWrites(on: On, left: number) {
  const refusals = { left }
  on('state.set', (_, e, next) => {
    if (refusals.left === 0) return next(e)
    refusals.left -= 1
    return { deny: 'it was made while ui.render is being dispatched' }
  })
  return refusals
}

async function refusal(act: () => Promise<unknown>): Promise<string> {
  try {
    await act()
  } catch (error) {
    return String(error)
  }
  return ''
}

test('one dot per prompt, those on screen lit', async ($, on) => {
  const { clock } = engine(on)
  expect(await resting($)).toBe('')
  await draw($, { u1: null, a1: TOP_CUT, u2: WHOLE, a2: null, u3: null, a3: null })
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('●●○')
})

test('one prompt alone gets no dots', async ($, on) => {
  const { clock } = engine(on, () => CHAT.slice(0, 2))
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('')
})

// The chat has 10 rows here, so three dots start on its fourth
test('the row at an edge of the screen holds the buttons, in the middle of the screen', async ($, on) => {
  const { clock } = engine(on)
  const labels = ['first prompt with two lines', 'second prompt', 'third prompt']
  await band($, 1)
  await draw($, { u1: null, a1: TOP_CUT, u2: WHOLE })
  await clock.advance(SETTLED)
  expect(await buttons($, 'a1', TOP_CUT)).toEqual({ chat: { top: 4 }, top: 3, labels })
  expect((await buttons($, 'u2', WHOLE)).labels).toEqual([])
  expect(await underlay($)).toEqual({ top: 3, left: WINDOW.columns - 2, glyphs: '●●○' })

  // The last row comes first where the screen cuts it: no row is painted over its card
  await band($, 1, SCROLLED)
  await draw($, { a1: null, u2: WHOLE, a2: END_CUT })
  await clock.advance(SETTLED)
  expect(await buttons($, 'a2', END_CUT)).toEqual({ chat: { bottom: 4 }, top: 3, labels })
  expect((await buttons($, 'u2', WHOLE)).labels).toEqual([])
})

test('with no row cut, the last row holds the buttons at the foot, and the message at the top elsewhere', async ($, on) => {
  const { clock } = engine(on)
  await band($, 1, SCROLLED)
  await draw($, { u1: null, a1: null, u2: WHOLE, a2: END_CUT })
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('○●○')

  // The foot of the chat, by a far jump that leaves a2 without a report
  await band($, 1)
  await draw($, { u3: WHOLE, a3: WHOLE })
  await clock.advance(SETTLED)
  expect(await buttons($, 'a3', WHOLE)).toMatchObject({ chat: { bottom: 0 }, top: 3 })
  expect((await buttons($, 'u3', WHOLE)).labels).toEqual([])
  expect(await resting($)).toBe('○○●')

  await band($, 1, SCROLLED)
  await draw($, { u3: null, a3: null, u2: WHOLE, a2: WHOLE })
  await clock.advance(SETTLED)
  expect((await buttons($, 'u2', WHOLE)).labels).toHaveLength(3)
  // A tool's row may stand above u2: what the underlay drew might not match the buttons
  expect(await resting($)).toBe('')
  expect(await areWaiting($, 'u2', WHOLE)).toBe(false)
})

test("another mod's rows above the prompt leave the last row's place a guess, not the first's", async ($, on) => {
  const { clock } = engine(on)
  const drawn = async (rows: Record<string, OnScreen | null>, isTaken: boolean) => {
    await bandList($, isTaken)
    await draw($, rows)
    await clock.advance(SETTLED)
    return resting($)
  }
  await band($, 1, SCROLLED)
  expect(await drawn({ a1: TOP_CUT, u2: WHOLE }, true)).toBe('●●○')
  expect(await drawn({ a1: null, a2: END_CUT }, true)).toBe('')
  expect((await buttons($, 'a2', END_CUT)).labels).toHaveLength(3)
  expect(await drawn({}, false)).toBe('○●○')
  await bandList($, true, 'desktop') // the desktop app's band takes nothing from this chat
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('○●○')
  // A row that fills the screen is cut at both ends
  const filling = { first: 2, last: 9, of: 20 }
  expect(await drawn({ u2: null, a2: filling }, true)).toBe('○●○')
  expect(await buttons($, 'a2', filling)).toMatchObject({ chat: { top: 2 - 1 }, top: 3 })
})

test('the buttons show under the pointer alone, or always where nothing else draws the dots', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  expect(await areWaiting($, 'a1', TOP_CUT)).toBe(false)
  await resting($)
  expect(await areWaiting($, 'a1', TOP_CUT)).toBe(true)
  // Until then empty ones take the click, as of a pointer the chat was scrolled under
  const ui = await mount($, 'a1', TOP_CUT)
  expect(await refusal(() => ui.press({ key: 'empty-u2' }))).toContain(NO_SCROLL)
  await ui.unmount()
})

test('a press asks for the jump', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a3: TOP_CUT })
  await clock.advance(SETTLED)
  const ui = await mount($, 'a3', TOP_CUT)
  expect(await refusal(() => ui.press({ key: 'u2' }))).toContain(NO_SCROLL)
  await ui.unmount()
})

test('rows left behind by a far jump do not stay lit', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { u3: WHOLE, a3: TOP_CUT })
  await clock.advance(SETTLED)
  // u3 and a3 are unmounted by the jump and report nothing
  await band($, 1, SCROLLED)
  await draw($, { u1: WHOLE, a1: END_CUT })
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('●○○')
})

test('a run of tool calls with no message on screen keeps the last lit dot', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a2: TOP_CUT })
  await clock.advance(SETTLED)
  await draw($, { a2: null, notice: TOP_CUT })
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('○●○')
  expect((await buttons($, 'notice', TOP_CUT)).labels).toHaveLength(3)
})

test("skill commands get a dot, tool results and Claude Code's own rows none", async ($, on) => {
  const { clock } = engine(on, () => [
    row('u0', 'user', '<bash-input> ls</bash-input>'),
    row('u1', 'user', '<div> is not centered, why?'),
    row('u2', 'user', '', { toolResults: [{ tool_use_id: 't1', text: 'ok', isError: false, result: 'ok' }] }),
    row('u3', 'user', '<task-notification>\n<task-id>b1</task-id></task-notification>'),
    row('u4', 'user', '[Request interrupted by user]'),
    row('u6', 'user', '<command-name>/compact</command-name>\n<command-message>compact</command-message>'),
    row('u7', 'user', 'This session is being continued from a previous conversation that ran out of context.'),
    row('u8', 'user', '<command-message>code:code-sweep</command-message>\n<command-name>/code:code-sweep</command-name>\n<command-args>src/ only</command-args>'),
    row('u9', 'user', '<command-message>init</command-message>\n<command-name>/init</command-name>'),
    row('u5', 'user', '<pasted_content id="7f">a log</pasted_content> explain this'),
  ])
  await draw($, { u1: TOP_CUT })
  await clock.advance(SETTLED)
  expect((await buttons($, 'u1', TOP_CUT)).labels).toEqual([
    '<div> is not centered, why?',
    '/code:code-sweep src/ only',
    '/init',
    'a log explain this',
  ])
})

test('a new prompt adds a dot, and a row the session does not hold is asked for once', async ($, on) => {
  let chat = CHAT.slice(0, 4)
  const { asked, clock } = engine(on, () => chat)
  await draw($, { a1: TOP_CUT, u2: WHOLE })
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('●●')

  chat = CHAT.slice(0, 5)
  await draw($, { u3: WHOLE })
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('●●●')

  const { reads } = asked
  for (const onScreen of [WHOLE, null, WHOLE]) {
    await draw($, { 'u-compacted': onScreen })
    await clock.advance(SETTLED)
  }
  expect(asked.reads).toBe(reads + 1)
  await draw($, { notice: WHOLE }) // no message, so none is missing from the list
  await clock.advance(SETTLED)
  expect(asked.reads).toBe(reads + 1)
})

test('a read refused before the session is bound is tried again', async ($, on) => {
  let isBound = false
  const { clock } = engine(on, () => {
    if (!isBound) throw new Error('no session is bound in this process')
    return CHAT
  })
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  isBound = true
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('●○○')
})

test('the redraw a write brings about writes nothing again', async ($, on) => {
  let writes = 0
  on('state.set', (_, e, next) => {
    writes += 1
    return next(e)
  })
  const { clock } = engine(on)
  const ui = await mount($, 'a1', TOP_CUT)
  for (let times = 0; times < 3; times += 1) await clock.advance(SETTLED)
  const first = writes
  expect(first).toBeGreaterThan(0)
  for (let times = 0; times < 3; times += 1) await clock.advance(SETTLED)
  await ui.unmount()
  expect(writes).toBe(first)
})

test('a write refused while a row is drawn is tried again', async ($, on) => {
  const refusals = refuseWrites(on, 2)
  const { clock } = engine(on)
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  await clock.advance(SETTLED)
  expect(refusals.left).toBe(0)
  expect(await resting($)).toBe('●○○')
})

test('/outline works while Claude Code refuses writes, and a new chat drops its search', async ($, on) => {
  const refusals = refuseWrites(on, 0)
  const { clock } = engine(on)
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  refusals.left = 2
  const asked = $.command.run({ ...COMMAND, args: 'third' }).catch(String)
  await clock.advance(SETTLED)
  expect(await asked).toContain(NO_JUMP)
  expect(refusals.left).toBe(0)
  expect((await buttons($, 'a1', TOP_CUT)).labels).toEqual(['third prompt'])

  refusals.left = 2
  await $.session.load({ messages: [] })
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  expect((await buttons($, 'a1', TOP_CUT)).labels).toHaveLength(3)
})

test('/outline hides the dots, the next session keeps them hidden, /outline brings them back', async ($, on) => {
  const { clock } = engine(on, () => CHAT, { stored: { isHidden: true } })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('')
  expect((await buttons($, 'a1', TOP_CUT)).labels).toEqual([])

  const run = () => $.command.run({ ...COMMAND, args: '' })
  expect((await run()).text).toContain('Click a dot')
  expect(await resting($)).toBe('●○○')
  expect((await run()).text).toBe('Hidden. /outline brings the dots back.')
  expect(await resting($)).toBe('')
})

test('/outline promises no dots in a chat shorter than the screen', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { u1: WHOLE, a1: WHOLE, u2: WHOLE, a2: WHOLE, u3: WHOLE, a3: WHOLE })
  await clock.advance(SETTLED)
  const run = () => $.command.run({ ...COMMAND, args: '' })
  expect((await run()).text).toContain('Hidden')
  expect((await run()).text).toContain('taller than the screen')
})

test('/outline <text> keeps the dots whose prompt holds it, /outline brings all back', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a2: TOP_CUT })
  await clock.advance(SETTLED)

  const run = (args: string) => $.command.run({ ...COMMAND, args })
  expect(await refusal(() => run('LINES'))).toContain(NO_JUMP)
  expect((await buttons($, 'a2', TOP_CUT)).labels).toEqual(['first prompt with two lines'])
  expect((await run('no such text')).text).toBe('No prompt holds "no such text".')
  expect(await resting($)).toBe('○')

  await run('')
  expect(await resting($)).toBe('○●○')

  // Hidden, they come back for a search
  await run('')
  expect(await resting($)).toBe('')
  expect(await refusal(() => run('second'))).toContain(NO_JUMP)
  expect(await resting($)).toBe('●')
})

test('off the fullscreen layout there are no dots, and /outline says what it needs', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a1: TOP_CUT }, { ...VIEW, isFullscreen: false })
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('')
  const presentation = { isFullscreen: false, columns: 150 }
  expect((await $.command.run({ ...COMMAND, args: '', presentation })).text).toContain('/tui fullscreen')
})

test('the dots stay in the middle of the chat, whatever its height', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a1: TOP_CUT })
  // Scrolled up, the chat's first row goes to the pinned prompt, and no dot moves for it
  for (const [maxRows, view, height, pinned] of [[1, FOOT, 10, 0], [5, FOOT, 14, 0], [5, SCROLLED, 14, 1]] as const) {
    await band($, maxRows, view)
    await clock.advance(SETTLED)
    const offset = Math.floor((height - 3) / 2)
    expect(await buttons($, 'a1', TOP_CUT)).toMatchObject({ chat: { top: 4 - pinned }, top: offset })
    expect((await underlay($)).top).toBe(offset)
  }
})

test('a window that grows by a row the band does not hear of moves the dots', async ($, on) => {
  const { clock } = engine(on)
  await band($, 1)
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  expect((await underlay($)).top).toBe(3)
  await underlay($, WINDOW.rows + 1)
  await clock.advance(SETTLED)
  expect((await underlay($, WINDOW.rows + 1)).top).toBe(4)
})

test("a subagent's transcript gets no dots, and the chat has them again after it", async ($, on) => {
  const { clock } = engine(on)
  await band($, 1)
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  await band($, 1, { agentId: 'agent-1' })
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('')
  expect((await buttons($, 'a1', TOP_CUT)).labels).toEqual([])
  await band($, 1)
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('●○○')
})

test("ctrl+o's transcript gets no dots, a verbose chat has them", async ($, on) => {
  const { clock } = engine(on)
  const seen = async (isExpanded: boolean) => {
    await draw($, { a1: TOP_CUT, u2: WHOLE }, { ...VIEW, isExpanded })
    await clock.advance(SETTLED)
    return (await buttons($, 'a1', TOP_CUT)).labels.length
  }
  expect(await seen(false)).toBe(3)
  expect(await seen(true)).toBe(0)
  expect(await seen(false)).toBe(3)

  // Verbose output turned on: the underlay is drawn, as it is not under ctrl+o
  expect(await seen(true)).toBe(0)
  await resting($)
  await clock.advance(SETTLED)
  expect(await seen(true)).toBe(3)

  // Turned off again: the transcript is told from the chat once more
  expect(await seen(false)).toBe(3)
  expect(await seen(true)).toBe(0)
})

test('a peer’s message drawn in full is not the transcript', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a1: TOP_CUT, u2: WHOLE })
  await draw($, { 'u-peer': WHOLE }, { ...VIEW, isExpanded: true })
  await clock.advance(SETTLED)
  expect((await buttons($, 'a1', TOP_CUT)).labels).toHaveLength(3)
})

test('a chat verbose from its start has dots', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a1: TOP_CUT, u2: WHOLE }, { ...VIEW, isExpanded: true })
  await clock.advance(SETTLED)
  expect((await buttons($, 'a1', TOP_CUT)).labels).toHaveLength(3)
})

test('a rewind and a clear take the dots of what they remove', async ($, on) => {
  let chat = CHAT
  const { clock } = engine(on, () => chat)
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('●○○')
  for (const [kept, glyphs] of [[4, '●○'], [0, '']] as const) {
    chat = CHAT.slice(0, kept)
    await $.session.load({ id: 's1', messages: chat })
    await draw($, { a1: TOP_CUT })
    await clock.advance(SETTLED)
    expect(await resting($)).toBe(glyphs)
  }
})

test('after a clear, a chat shorter than the screen has neither dots nor buttons', async ($, on) => {
  let chat = CHAT
  const { clock } = engine(on, () => chat)
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  const clear = '<command-name>/clear</command-name>'
  chat = [row('u6', 'user', clear), row('u7', 'user', 'one'), row('a7', 'assistant', 'two'), row('u8', 'user', 'three')]
  await $.session.load({ messages: [] })
  await draw($, { u7: WHOLE, a7: WHOLE, u8: WHOLE })
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('')
  for (const id of ['u7', 'a7', 'u8']) expect((await buttons($, id, WHOLE)).labels).toEqual([])
})

test('a slow read of the messages does not lose the row at the top', async ($, on) => {
  const { clock } = engine(on, () => CHAT, { delay: 200 })
  await draw($, { u2: WHOLE, a2: WHOLE })
  await clock.advance(SETTLED)
  await draw($, { notice: WHOLE })
  await clock.advance(SETTLED)
  await clock.advance(200)
  expect((await buttons($, 'notice', WHOLE)).labels).toHaveLength(3)
})

test('a prompt sent while Claude works gets a dot where it stands', async ($, on) => {
  let isHeld = true
  const { clock } = engine(on, () => CHAT, { after: () => (isHeld ? CHAT.slice(3) : undefined) })
  const labels = async () => (await buttons($, 'a1', TOP_CUT)).labels
  const load = async () => {
    await $.session.load({ id: 's1' })
    await draw($, { a1: TOP_CUT })
    await clock.advance(SETTLED)
  }
  const late = ['first prompt with two lines', 'second prompt', 'u-late', 'third prompt']
  await draw($, { a1: TOP_CUT, u2: WHOLE, 'u-late': WHOLE, 'u-peer': WHOLE }) // the last from no person
  await clock.advance(SETTLED)
  expect(await labels()).toEqual(late)

  // A clear leaves it out, though the row it stood after is here; a resume has it again
  isHeld = false
  for (let times = 0; times < 4; times += 1) await load()
  expect(await labels()).toHaveLength(3)
  isHeld = true
  await load()
  await draw($, { 'u-late': WHOLE })
  await clock.advance(SETTLED)
  expect(await labels()).toEqual(late)
})

test('a prompt with no place is not looked for without end', async ($, on) => {
  const { asked, clock } = engine(on)
  await draw($, { a1: TOP_CUT, 'u-compacted': WHOLE })
  await clock.advance(SETTLED)
  for (const id of ['a7', 'a8', 'a9', 'a10', 'a11']) {
    await draw($, { [id]: WHOLE })
    await clock.advance(SETTLED)
  }
  expect(asked.reads).toBeGreaterThan(5)
  expect(asked.places).toBe(3)
})

test('the card shows the prompt and how the reply starts, upwards at the foot of the chat', async ($, on) => {
  const { clock } = engine(on, () => [...CHAT.slice(0, 4), row('u3', 'user', 'third prompt '.repeat(9)), ...CHAT.slice(5)])
  await band($, 0)
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  const ui = await mount($, 'a1', TOP_CUT)
  const cards = []
  for (const id of ['u1', 'u2', 'u3']) cards.push(JSON.stringify(await ui.find({ key: `card-${id}` })))
  await ui.unmount()
  expect(cards[0]).toContain('reply one')
  // Below the last of rows 3 to 5, of 9, there is no room for its five rows and Claude Code's button
  expect(cards.map(card => /"(top|bottom)":\d/.exec(card)?.[0])).toEqual(['"top":2', '"top":3', '"bottom":2'])
})

/** The labels of the dots whose cards this drawing holds. */
async function cardsIn(ui: Pick<Awaited<ReturnType<typeof mount>>, 'findAll' | 'unmount'>) {
  const found = await ui.findAll({ type: 'Box' })
  await ui.unmount()
  return found.map(({ props }) => String(props.key)).filter(key => key.startsWith('card-'))
}

test('the last thing in the chat holds the cards: what stands under a row is painted over it', async ($, on) => {
  const { clock } = engine(on)
  on('ui.render', { component: 'Spinner' }, () => ({ type: 'Box', props: {}, children: [] }))
  const spinner = () =>
    $.ui.mount({
      ...SITE,
      component: 'Spinner',
      requestId: 'session',
      viewport: { ...WINDOW, isFullscreen: true },
      props: { word: 'Working', message: null, suffix: '…', mode: 'thinking' },
    })
  const cards = ['card-u1', 'card-u2', 'card-u3']
  await band($, 1)
  await draw($, { a1: TOP_CUT, u2: WHOLE, a2: WHOLE })
  await clock.advance(SETTLED)
  expect((await buttons($, 'a1', TOP_CUT)).labels).toHaveLength(3)
  expect(await cardsIn(await mount($, 'a1', TOP_CUT))).toEqual([])
  expect(await cardsIn(await mount($, 'a2', WHOLE))).toEqual(cards)
  expect((await buttons($, 'a2', WHOLE)).chat).toEqual({ bottom: 0 })
  expect(await cardsIn(await spinner())).toEqual([])

  await band($, 1, FOOT, true)
  await clock.advance(SETTLED)
  expect(await cardsIn(await mount($, 'a2', WHOLE))).toEqual([])
  expect(await cardsIn(await spinner())).toEqual(cards)
})

const TWENTY = Array.from({ length: 20 }, (_, at): Dot => ({ id: `u${at}`, text: '', answer: null, reply: '', at }))

const at = (first: number) => ({ first, last: first })

test('a long column leaves two rows free at both ends, and groups what does not fit', () => {
  const drawn = (current: number, height: number) => {
    const from = openFrom(TWENTY, at(current), height, 0)
    const { marks, offset } = columnOf(TWENTY, at(current), { height, from })
    return { glyphs: marks.map(mark => mark.glyph).join(''), offset }
  }
  expect(drawn(0, 24)).toEqual({ glyphs: `●${'○'.repeat(19)}`, offset: 2 })
  expect(drawn(0, 14)).toEqual({ glyphs: '●○○○○⋮⋮⋮⋮⋮', offset: 2 })
  expect(drawn(10, 14)).toEqual({ glyphs: '⋮⋮⋮○○●○○⋮⋮', offset: 2 })
  expect(drawn(19, 14)).toEqual({ glyphs: '⋮⋮⋮⋮⋮○○○○●', offset: 2 })
})

test('groups hold every other dot once, in order, on each side of the screen that has any', () => {
  for (let rows = 4; rows <= 20; rows += 1) {
    for (let from = 0; from <= TWENTY.length - Math.ceil(rows / 2); from += 1) {
      const groups = grouped(TWENTY, rows, from)
      expect(groups).toHaveLength(rows)
      expect(groups.every(group => group.length > 0)).toBe(true)
      expect(groups.flat()).toEqual(TWENTY)
      if (rows < TWENTY.length) expect(groups.find(group => group[0]?.at === from)).toHaveLength(1)
    }
  }
})

test('a column with no room for groups shows the dots around the screen', () => {
  const shown = (rows: number, from: number) => grouped(TWENTY, rows, from).map(group => group.map(dot => dot.at))
  expect(shown(3, 8)).toEqual([[8], [9], [10]])
  expect(shown(0, 8)).toEqual([])
  expect(shown(-3, 8)).toEqual([])
})

test('the single dots stay for a second click while the screen is among them', () => {
  const height = 14 // ten rows, five of them for single dots
  const from = (current: number, before: number) => openFrom(TWENTY, at(current), height, before)
  expect(from(10, 0)).toBe(8)
  expect([8, 10, 12].map(current => from(current, 8))).toEqual([8, 8, 8])
  expect(from(7, 8)).toBe(5)
  expect(from(13, 8)).toBe(11)
  expect(from(0, 8)).toBe(0)
  expect(from(19, 8)).toBe(15)
  expect(openFrom(TWENTY.slice(0, 3), at(0), height, 8)).toBe(0) // after a clear
})

/** A line of the transcript; those after it name it as their parent. */
function line(type: 'user' | 'assistant', uuid: string, parentUuid: string | null, content: unknown, more = {}) {
  return { type, uuid, parentUuid, message: { role: type, content }, ...more }
}

const text = (...texts: string[]) => texts.map(each => ({ type: 'text', text: each }))

// Two exchanges, a compaction, and the chat from its summary on: the message list has the last three alone
const COMPACTED: readonly ({ uuid: string } & Record<string, unknown>)[] = [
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
const LISTED = [row('sum', 'user', 'This session is being continued from a previous conversation'), ...CHAT.slice(4)]

const fileOf = (lines: readonly object[]) => `${lines.map(each => JSON.stringify(each)).join('\n')}\n`

function historyOf(lines: readonly object[], size = Infinity): History {
  const history = new History()
  const written = fileOf(lines)
  for (let start = 0; start < written.length; start += size) history.add(written.slice(start, start + size))
  return history
}

const idsOf = (messages: readonly { uuid?: string }[]) => messages.map(({ uuid }) => uuid)

test('the transcript is followed across a compaction, wherever its pieces are cut', () => {
  const ids = ['u1', 'a1', 'u2', 'a2', 'sum', 'u3', 'late', 'a3']
  for (const size of [1, 7, 100, Infinity]) expect(idsOf(historyOf(COMPACTED, size).chat(LISTED))).toEqual(ids)
  const [, reply] = historyOf(COMPACTED).chat(LISTED)
  expect(reply).toEqual({ uuid: 'a1', role: 'assistant', text: 'reply\none' })
})

test('a compaction that names a message never written goes on from the one before it', () => {
  const side = line('assistant', 'side2', 'side', "a subagent's reply", { isSidechain: true })
  const lines = COMPACTED.flatMap(each => (each.uuid === 'cut' ? [side, { ...each, logicalParentUuid: 'unwritten' }] : [each]))
  expect(idsOf(historyOf(lines).chat(LISTED)).slice(0, 5)).toEqual(['u1', 'a1', 'u2', 'a2', 'sum'])
})

test('a transcript that is broken, in a circle or of another chat ends the way back', () => {
  const circle = [line('user', 'u1', 'a1', 'one'), line('assistant', 'a1', 'u1', 'two')]
  expect(idsOf(historyOf(circle).chat([row('a1', 'assistant', '')]))).toEqual(['u1', 'a1'])
  expect(historyOf(circle).chat(CHAT.slice(4))).toEqual([])
  const history = historyOf(circle)
  history.add('null\n{"type":"user","uu\n')
  expect(history.chat(CHAT.slice(0, 2))).toHaveLength(2)
})

test('dots from before a compaction and of prompts sent mid-turn come from the transcript', () => {
  const trail = new Trail()
  trail.load(LISTED)
  expect(idsOf(trail.dots.map(({ id }) => ({ uuid: id })))).toEqual(['u3'])
  trail.recall(historyOf(COMPACTED))
  expect(trail.dots.map(({ id, reply }) => [id, reply])).toEqual([['u1', 'reply one'], ['u2', 'reply two'], ['u3', ''], ['late', 'reply three']])
  // They stay as the chat goes on, until it is another
  trail.load([...LISTED, row('u4', 'user', 'fourth prompt')])
  expect(trail.dots).toHaveLength(5)
  trail.clear()
  trail.load(LISTED)
  expect(trail.dots).toHaveLength(1)
})

test('a resumed chat has a dot for each prompt it shows, listed or not', async ($, on) => {
  let transcript = fileOf(COMPACTED)
  const { clock } = engine(on, () => LISTED, { transcript: () => transcript })
  const resume = async () => {
    await $.session.load({ messages: [] })
    await draw($, { a3: TOP_CUT })
    await clock.advance(SETTLED)
    await clock.advance(SETTLED)
    return (await buttons($, 'a3', TOP_CUT)).labels
  }
  // The same chat resumed again is read again
  for (let times = 0; times < 2; times += 1) {
    expect(await resume()).toEqual(['first prompt', 'second prompt', 'third prompt', 'and this'])
  }
  transcript = ''
  expect(await resume()).toEqual([]) // one prompt alone
})

test('without a transcript the listed prompts have their dots', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('●○○')
})

test('the way to an old prompt starts at the closest row Claude Code finds, and goes on over those drawn', () => {
  const trail = new Trail()
  trail.load(LISTED)
  trail.recall(historyOf(COMPACTED))
  expect(trail.startsTo('u1')).toEqual(['sum', 'u3', 'a3'])
  trail.report('u2', WHOLE)
  expect(trail.startsTo('u1')).toEqual(['u2', 'sum', 'u3', 'a3'])
  expect(trail.isAbove('u1', 'sum')).toBe(true)
  expect(trail.isAbove('sum', 'u1')).toBe(false)
  const drawn = new Set(['a1', 'u2', 'sum', 'a3'])
  expect(trail.ahead(drawn, 'sum', 'u1')).toEqual(['a1', 'u2'])
  expect(trail.ahead(drawn, 'a1', 'a3')).toEqual(['a3', 'sum', 'u2'])
  expect(trail.ahead(drawn, 'a1', 'u1')).toEqual([])
})

const MANY = Array.from({ length: 30 }, (_, n) => row(`u${n}`, 'user', `prompt ${n}`))

test("a group's card says how many prompts it holds and how the first ones start, and a press goes to the first", async ($, on) => {
  const { clock } = engine(on, () => MANY)
  await band($, 5) // 14 rows of chat, ten of them for dots
  await draw($, { u28: TOP_CUT, u29: WHOLE })
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('⋮⋮⋮⋮⋮○○○●●')
  const ui = await mount($, 'u29', WHOLE)
  const card = JSON.stringify(await ui.find({ key: 'card-u5' }))
  await ui.unmount()
  expect(card).toContain('5 prompts')
  for (const n of [5, 6, 7]) expect(card).toContain(`"prompt ${n}"`)
  expect(card).not.toContain('"prompt 8"')
  const held = await mount($, 'u28', TOP_CUT)
  expect(await refusal(() => held.press({ key: 'u5' }))).toContain(NO_SCROLL)
  await held.unmount()
})

test('at rest the buttons draw nothing: blanks would cut a hole into a picture under them', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  await resting($)
  const ui = await mount($, 'a1', TOP_CUT)
  const empty = await ui.find({ key: 'empty-u2' })
  const strip = await ui.find({ key: 'dots' })
  await ui.unmount()
  // Its one character stands left of the strip, which cuts it off
  expect(empty?.text.trim()).toBe('○')
  expect(strip?.props.overflow).toBe('hidden')
  expect(JSON.stringify(strip)).toContain('"left":-2')
})

test("a row as narrow as its text is as wide as the chat to the dots", async ($, on) => {
  engine(on)
  const ui = await mount($, 'notice', WHOLE)
  const boxes = await ui.findAll({ type: 'Box' })
  await ui.unmount()
  expect(boxes.some(({ props }) => props.width === WINDOW.columns - 3 && props.height === 0)).toBe(true)
})

test("at the foot, a notice of Claude Code's under the last row leaves its place a guess", () => {
  const carrier = new Carrier()
  carrier.report('u2', WHOLE)
  carrier.report('a2', WHOLE)
  carrier.settle('u2', { isAtFoot: true })
  expect(carrier).toMatchObject({ id: 'a2', isSure: true })
  carrier.settle('u2', { isAtFoot: true, endsInNotice: true })
  expect(carrier).toMatchObject({ id: 'u2', isTopmost: true, isSure: false })
  // The spinner is under the notice
  carrier.settle('u2', { isAtFoot: true, endsInNotice: true, isWorking: true })
  expect(carrier).toMatchObject({ id: 'Spinner', isSure: true })
})

test('a transcript tells whether the chat ends in a notice', () => {
  const notice = { type: 'system', subtype: 'informational', uuid: 'n1', parentUuid: 'a3' }
  // An attachment is not drawn
  expect(historyOf([...COMPACTED, notice, { type: 'attachment', uuid: 'date', parentUuid: 'n1' }]).endsInNotice).toBe(true)
  expect(historyOf([...COMPACTED, notice, line('user', 'u4', 'n1', 'on')]).endsInNotice).toBe(false)
})

test('a click goes to the prompt, a second one to the answer, a third back', () => {
  const trail = new Trail()
  trail.load(CHAT)
  const [first, second] = trail.dots as [Dot, Dot]
  expect(trail.click(first)).toBe('u1')
  trail.arrive('u1')
  expect(trail.click(first)).toBe('a1')
  expect(trail.click(first)).toBe('u1')
  expect(trail.click(second)).toBe('u2')
  // Scrolled away from it since
  trail.report('u2', null)
  expect(trail.click(second)).toBe('u2')
  trail.arrive('u2')
  trail.clear()
  trail.arrive('u2')
  expect(trail.click(second)).toBe('u2')
})

test('a chat resumed with command output alone on screen has its dots', async ($, on) => {
  const { clock } = engine(on)
  await band($, 1)
  await $.session.load({ messages: [] })
  await draw($, { notice: WHOLE })
  await clock.advance(SETTLED)
  expect((await buttons($, 'notice', WHOLE)).labels).toHaveLength(3)
  expect(await resting($)).toBe('○○○')
})

test('a new conversation starts with nothing on screen', () => {
  const trail = new Trail()
  trail.load(CHAT)
  trail.report('a2', TOP_CUT)
  expect(trail.settle()).toEqual({ first: 1, last: 1 })
  trail.clear()
  expect(trail.settle()).toBeNull()
})

test('a prompt the message list has caught up with has one dot', () => {
  const trail = new Trail()
  trail.load(CHAT.slice(0, 4))
  trail.place('u3', 'third prompt', '')
  trail.load(CHAT)
  expect(trail.dots.map(dot => dot.id)).toEqual(['u1', 'u2', 'u3'])
})

test('a row that grows below leaves the buttons on the row at the top, a jump does not', () => {
  const carrier = new Carrier()
  carrier.report('tool', TOP_CUT)
  carrier.report('a1', { first: 0, last: 1, of: 2 })
  carrier.settle('a1', { isAtFoot: true })
  expect(carrier.id).toBe('tool')
  carrier.report('a1', { first: 0, last: 2, of: 3 })
  carrier.settle('a1', { isAtFoot: true })
  expect(carrier.id).toBe('tool')

  carrier.leave()
  carrier.report('a1', { first: 0, last: 3, of: 4 })
  carrier.settle('a1', { isAtFoot: true })
  expect(carrier.id).toBe('a1')
})

test('a row that grows above the screen leaves the buttons on the last row', () => {
  const carrier = new Carrier()
  carrier.report('a1', TOP_CUT)
  carrier.report('a2', END_CUT)
  carrier.settle('', { isAtFoot: false })
  carrier.report('a1', { first: 5, last: 10, of: 11 })
  carrier.settle('', { isAtFoot: false })
  expect(carrier.id).toBe('a2')
  carrier.report('a2', WHOLE)
  carrier.report('a1', TOP_CUT)
  carrier.settle('', { isAtFoot: false })
  expect(carrier.id).toBe('a1')
})

test('a jump there and back finds the row at the edge again', () => {
  const carrier = new Carrier()
  for (const [top, end] of [['u1', 'a1'], ['u2', 'a2'], ['u1', 'a1']] as const) {
    carrier.report(top, WHOLE)
    carrier.report(end, END_CUT)
    carrier.settle(top, { isAtFoot: false })
    expect(carrier.id).toBe(end)
  }
})

test('the foot of the chat has no row cut below, whatever the last report said', () => {
  const carrier = new Carrier()
  carrier.report('a1', END_CUT)
  carrier.settle('', { isAtFoot: false })
  expect(carrier).toMatchObject({ id: 'a1', isTopmost: false, isSure: true })
  // The band's word of the foot can come after the rows'
  carrier.settle('', { isAtFoot: true })
  expect(carrier.id).toBe('')
  carrier.settle('', { isAtFoot: false })
  expect(carrier.id).toBe('a1')
})

test('a row that leaves the screen gives the buttons up', () => {
  const carrier = new Carrier()
  carrier.report('a1', TOP_CUT)
  carrier.report('u2', WHOLE)
  carrier.settle('', { isAtFoot: false })
  expect(carrier.id).toBe('a1')
  carrier.report('a1', null)
  carrier.settle('u2', { isAtFoot: false })
  expect(carrier).toMatchObject({ id: 'u2', isSure: false })
})

test('the lowest row is the newest, but for those that come in at the top', () => {
  const carrier = new Carrier()
  const lowest = (rows: Record<string, OnScreen>, size: string) => {
    for (const [id, seen] of Object.entries(rows)) carrier.report(id, seen)
    carrier.settle('u2', { isAtFoot: true, size })
    return carrier.lowest
  }
  expect(lowest({ a1: TOP_CUT, u2: WHOLE }, '80x24')).toBe('u2')
  expect(lowest({ a2: WHOLE }, '80x24')).toBe('a2')
  // The chat got shorter, and the window then taller
  expect(lowest({ a1: WHOLE, u1: TOP_CUT }, '80x24')).toBe('a2')
  expect(lowest({ u1: WHOLE, a0: WHOLE }, '80x40')).toBe('a2')
  expect(lowest({ u3: WHOLE }, '80x40')).toBe('u3')
})

test('rows scrolled in from above stay above, however often they report', () => {
  const carrier = new Carrier()
  carrier.report('a1', TOP_CUT)
  carrier.report('u2', WHOLE)
  carrier.report('a2', END_CUT)
  carrier.settle('a1', { isAtFoot: false })
  expect(carrier.lowest).toBe('a2')
  carrier.report('a1', WHOLE)
  carrier.report('u1', END_CUT)
  carrier.report('u1', WHOLE)
  carrier.report('a2', null)
  carrier.settle('u1', { isAtFoot: false })
  expect(carrier).toMatchObject({ id: 'u1', isTopmost: true, isSure: false, lowest: 'u2' })
  carrier.report('a2', WHOLE)
  carrier.settle('u1', { isAtFoot: false })
  expect(carrier.lowest).toBe('a2')
})

test('a far jump to the foot forgets the row that was cut at the top', () => {
  const carrier = new Carrier()
  carrier.report('a1', TOP_CUT)
  carrier.settle('', { isAtFoot: false })
  carrier.report('u3', WHOLE)
  carrier.settle('u3', { isAtFoot: true })
  expect(carrier.id).toBe('u3')
})

test('rows a far jump left at the other end are not lit with the new ones', () => {
  const trail = new Trail()
  trail.load(CHAT)
  trail.report('u1', WHOLE)
  trail.report('a1', END_CUT)
  trail.report('u3', WHOLE)
  trail.report('a3', WHOLE)
  expect(trail.settle()).toEqual({ first: 2, last: 2 })
})

test('what is lit ends at a row off the screen', () => {
  const trail = new Trail()
  trail.load(CHAT)
  trail.report('u1', WHOLE)
  trail.report('a2', null)
  trail.report('u3', WHOLE)
  expect(trail.settle()).toEqual({ first: 2, last: 2 })
})

test('what is lit ends at the row the screen cuts', () => {
  const trail = new Trail()
  trail.load(CHAT)
  trail.arrive('u3') // a skill command: it never reports itself, nor that it left
  trail.report('u1', WHOLE)
  trail.report('a1', END_CUT)
  expect(trail.settle()).toEqual({ first: 0, last: 0 })
})

test('a prompt sent mid-turn waits for the message after it to be read', () => {
  const trail = new Trail()
  trail.load(CHAT.slice(0, 4))
  expect(trail.place('late', 'and this', 'a3')).toBe(false)
  expect(trail.place('late', 'and this', '')).toBe(true)
  trail.load(CHAT)
  expect(trail.dots.map(dot => dot.id)).toEqual(['u1', 'u2', 'late', 'u3'])
})

test('a long prompt is found by its end', () => {
  const trail = new Trail()
  trail.load([row('u1', 'user', `${'word '.repeat(100)}needle`), row('u2', 'user', 'short')])
  expect(trail.matching('Needle').map(dot => dot.id)).toEqual(['u1'])
})

test("a dot's answer is the last text under its prompt, not the text before a tool call", () => {
  const trail = new Trail()
  trail.load([
    row('u1', 'user', 'read it'),
    row('a1', 'assistant', 'starting'),
    row('t1', 'user', '', { toolResults: [{ tool_use_id: 't', text: 'ok', isError: false, result: 'ok' }] }),
    row('a2', 'assistant', 'done'),
    row('a3', 'assistant', ''),
    row('u2', 'user', 'not answered yet'),
  ])
  expect(trail.dots.map(dot => dot.answer)).toEqual(['a2', null])
})

test('stepping up stops at the prompt of the exchange on screen first', () => {
  const trail = new Trail()
  trail.load(CHAT)
  const up = () => trail.nearest(trail.dots, 'up')?.id
  trail.report('u3', null)
  trail.report('a3', TOP_CUT)
  expect(up()).toBe('u3')
  trail.report('u3', WHOLE)
  trail.report('a3', WHOLE)
  trail.report('a2', null)
  expect(up()).toBe('u2')
  expect(trail.nearest(trail.dots, 'down')).toBeUndefined()
  trail.report('u1', WHOLE)
  expect(trail.nearest(trail.dots, 'down')?.id).toBe('u2')
})

test('a skill command, whose row never reports, does not hold the steps up', () => {
  const trail = new Trail()
  trail.load(CHAT)
  const up = () => trail.nearest(trail.dots, 'up')?.id
  trail.report('a1', null)
  trail.report('a2', TOP_CUT)
  expect(up()).toBe('u2')
  trail.report('a2', WHOLE)
  trail.arrive('u2')
  expect(up()).toBe('u1')
  // Scrolled down again, away from it
  trail.report('a2', TOP_CUT)
  expect(up()).toBe('u2')
})

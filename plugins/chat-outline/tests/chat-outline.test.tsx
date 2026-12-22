import type { OnScreen, SessionMessage } from 'claude-code'
import type { TestBody } from 'claude-code/testing'
import { expect, mock, test } from 'claude-code/testing'

import { CHAT, COMPACTED, echo, END_CUT, fileOf, LISTED, row, TOP_CUT, WHOLE } from './fixtures'

type On = Parameters<typeof mock.clock>[0]
type Kit = Parameters<TestBody>[0]

const SETTLED = 100 // past the wait the mod groups redraws by
const WINDOW = { columns: 150, rows: 18 } // `band($, 1)` leaves the chat 10 rows of it
const SITE = { plugin: 'chat-outline', surface: 'terminal' } as const

type World = {
  stored?: Record<string, unknown>
  after?: (id: string) => SessionMessage[] | undefined // the messages that follow a row
  delay?: () => number // how long the message list takes, from now on
  transcript?: () => string // the session's file
}

/** Stands for the engine beneath the mod, and records what the mod asks of it. */
function engine(on: On, chat = () => CHAT, { stored = {}, after = () => undefined, delay = () => 0, transcript }: World = {}) {
  const asked = { reads: 0, places: 0 }
  const clock = mock.clock(on)
  mock.store(on, stored)
  on('session.messages', async (_, e) => {
    const rows = chat() // as they are when asked for, however late the answer
    const wait = delay()
    if (wait > 0) await clock.sleep(wait)
    if (e.after === undefined) asked.reads += 1
    else asked.places += 1
    if (e.after !== undefined) return { value: after(e.after) ?? { deny: `no row ${e.after}` } }
    return { value: rows }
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

// The kit has no transcript to scroll and refuses the mod's `$.ui.scroll`: here a test
// sees that a jump is asked for, and `jump.test.ts` where it goes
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
  const { clock } = engine(on, () => CHAT, { delay: () => 200 })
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

test('a chat resumed with command output alone on screen has its dots', async ($, on) => {
  const { clock } = engine(on)
  await band($, 1)
  await $.session.load({ messages: [] })
  await draw($, { notice: WHOLE })
  await clock.advance(SETTLED)
  expect((await buttons($, 'notice', WHOLE)).labels).toHaveLength(3)
  expect(await resting($)).toBe('○○○')
})

test("a command's echo on screen has the row draw the dots: its gray would hide those of the underlay", async ($, on) => {
  const { clock } = engine(on, () => [...CHAT.slice(0, 2), echo('c1'), ...CHAT.slice(2)])
  await band($, 1)
  await draw($, { u1: null, a1: TOP_CUT, u2: WHOLE })
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('')
  expect(await areWaiting($, 'u2', WHOLE)).toBe(false)
  expect((await buttons($, 'u2', WHOLE)).labels).toHaveLength(3)
  expect((await buttons($, 'a1', TOP_CUT)).labels).toEqual([])

  // The echo has left the screen
  await draw($, { a1: null, u2: TOP_CUT })
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('○●○')
  expect(await areWaiting($, 'u2', TOP_CUT)).toBe(true)
})

test('a transcript read while the dots are written is drawn too', async ($, on) => {
  const { clock } = engine(on, () => LISTED, { transcript: () => fileOf(COMPACTED) })
  on('state.set', async (_, e, next) => {
    await clock.sleep(10) // shorter than the wait for the next redraw
    return next(e)
  })
  await draw($, { a3: TOP_CUT })
  for (let times = 0; times < 5; times += 1) await clock.advance(SETTLED)
  expect((await buttons($, 'a3', TOP_CUT)).labels).toHaveLength(4)
})

test('a slow read of the chat before a clear does not bring its dots back', async ($, on) => {
  let chat = CHAT
  let wait = 200
  const { clock } = engine(on, () => chat, { delay: () => wait })
  await draw($, { a1: TOP_CUT })
  await clock.advance(50) // the read is under way
  chat = [row('u7', 'user', 'one'), row('a7', 'assistant', 'two'), row('u8', 'user', 'three')]
  wait = 0
  await $.session.load({ messages: [] })
  await draw($, { a7: TOP_CUT, u8: WHOLE })
  await clock.advance(SETTLED)
  for (let times = 0; times < 3; times += 1) await clock.advance(SETTLED)
  await draw($, { a7: TOP_CUT, u8: WHOLE })
  await clock.advance(SETTLED)
  expect((await buttons($, 'a7', TOP_CUT)).labels).toEqual(['one', 'three'])
})

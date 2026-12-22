import type { OnScreen, SessionMessage } from 'claude-code'
import type { TestBody } from 'claude-code/testing'
import { expect, mock, test } from 'claude-code/testing'

import { Carrier, fitting } from '../hooks/carrier'
import { Trail } from '../hooks/trail'

type On = Parameters<typeof mock.clock>[0]
type Kit = Parameters<TestBody>[0]

const SETTLED = 100 // past the wait the mod groups redraws by
const WINDOW = { columns: 150, rows: 18 } // the chat gets 10 rows of it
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

/** Stands for the engine beneath the mod, and records what the mod asks of it. */
function engine(on: On, chat: () => SessionMessage[] = () => CHAT, stored: Record<string, unknown> = {}) {
  const asked = { reads: 0 }
  const clock = mock.clock(on)
  mock.store(on, stored)
  on('session.messages', () => {
    asked.reads += 1
    return { value: chat() }
  })
  on('command.register', () => ({ value: { command: 'outline' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('ui.render', { component: 'Underlay' }, () => ({ type: 'Box', props: {}, children: [] }))
  return { asked, clock }
}

const COMMAND = { command: 'outline', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 150 } } as const

function mount($: Kit, requestId: string, onScreen: OnScreen | null, isFullscreen = true) {
  const site = { ...SITE, requestId, viewport: { ...WINDOW, isFullscreen } } as const
  if (requestId.startsWith('u')) {
    const props = { text: requestId, origin: { kind: 'composer' }, isExpanded: false, onScreen } as const
    return $.ui.mount({ ...site, component: 'UserMessage', props })
  }
  if (requestId.startsWith('a')) {
    return $.ui.mount({ ...site, component: 'AssistantMessage', props: { text: requestId, isFirstOfReply: true, onScreen } })
  }
  return $.ui.mount({ ...site, component: 'InfoNotice', props: { text: requestId, command: null, onScreen } })
}

/** Draws chat rows as the surface does: on screen, or outside it (null). */
async function draw($: Kit, rows: Record<string, OnScreen | null>, isFullscreen = true) {
  for (const [requestId, onScreen] of Object.entries(rows)) {
    const ui = await mount($, requestId, onScreen, isFullscreen)
    await ui.unmount()
  }
}

/** The dots at rest from the top down: ● on screen, ○ not, · with more beyond; '' for none. */
async function resting($: Kit, view: { agentId?: string } = {}): Promise<string> {
  const ui = await $.ui.mount({
    ...SITE,
    component: 'Underlay',
    requestId: 'site:underlay',
    viewport: { ...WINDOW, isFullscreen: true },
    props: { ...WINDOW, isWorking: false, view },
  })
  const found = await ui.findAll({ type: 'Text' })
  await ui.unmount()
  return found.map(({ text }) => text).join('')
}

/** What a click finds on this row: a button per dot, and the row the first is on. */
async function buttons($: Kit, rowId: string, onScreen: OnScreen) {
  const ui = await mount($, rowId, onScreen)
  const strip = await ui.find({ key: 'dots' })
  const found = await ui.findAll({ type: 'Button' })
  await ui.unmount()
  return { top: strip?.props.top, labels: found.map(({ props }) => props.label) }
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
  await draw($, { u1: null, a1: TOP_CUT, u2: WHOLE })
  await clock.advance(SETTLED)
  expect(await buttons($, 'a1', TOP_CUT)).toEqual({ top: 4 + 3, labels })
  expect((await buttons($, 'u2', WHOLE)).labels).toEqual([])

  // A jump puts a prompt at the top, whole
  await draw($, { a1: null, u2: WHOLE, a2: END_CUT })
  await clock.advance(SETTLED)
  expect(await buttons($, 'u2', WHOLE)).toEqual({ top: 3, labels })

  // The chat's first prompt has the banner above it: only the last row's place is known
  await draw($, { u2: null, a2: null, u1: WHOLE, a1: END_CUT })
  await clock.advance(SETTLED)
  expect(await buttons($, 'a1', END_CUT)).toEqual({ top: 5 + 1 - 10 + 3, labels })
})

test('the buttons show under the pointer alone, or always where nothing else draws the dots', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  const display = async () => {
    const ui = await mount($, 'a1', TOP_CUT)
    const strip = await ui.find({ key: 'dots' })
    await ui.unmount()
    return JSON.stringify(strip).includes('"backgroundColor":"userMessageBackground","display":"none"')
  }
  expect(await display()).toBe(false)
  await resting($)
  expect(await display()).toBe(true)
})

// The kit has no transcript to scroll and refuses `$.ui.scroll`, so this shows
// that a press asks for it; where it lands is seen only in a live session
test('a press asks for the jump', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a3: TOP_CUT })
  await clock.advance(SETTLED)
  const ui = await mount($, 'a3', TOP_CUT)
  let refusal = ''
  try {
    await ui.press({ key: 'u2' })
  } catch (error) {
    refusal = String(error)
  }
  expect(refusal).toContain('no implementation for ui.scroll')
  await ui.unmount()
})

test('rows left behind by a far jump do not stay lit', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { u3: WHOLE, a3: TOP_CUT })
  await clock.advance(SETTLED)
  // u3 and a3 are unmounted by the jump and report nothing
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

test('a write refused while a row is drawn is tried again', async ($, on) => {
  let refusals = 2
  on('state.set', (_, e, next) => {
    if (refusals === 0) return next(e)
    refusals -= 1
    return { deny: 'it was made while ui.render is being dispatched' }
  })
  const { clock } = engine(on)
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  await clock.advance(SETTLED)
  expect(refusals).toBe(0)
  expect(await resting($)).toBe('●○○')
})

test('/outline hides the dots, the next session keeps them hidden, /outline brings them back', async ($, on) => {
  const { clock } = engine(on, () => CHAT, { isHidden: true })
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

test('/outline <text> keeps the dots whose prompt holds it, /outline brings all back', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a2: TOP_CUT })
  await clock.advance(SETTLED)

  const run = (args: string) => $.command.run({ ...COMMAND, args })
  expect((await run('LINES')).text).toContain('1 found')
  expect((await buttons($, 'a2', TOP_CUT)).labels).toEqual(['first prompt with two lines'])
  expect((await run('no such text')).text).toBe('No prompt holds "no such text".')
  expect(await resting($)).toBe('○')

  await run('')
  expect(await resting($)).toBe('○●○')
})

test('off the fullscreen layout there are no dots, and /outline says what it needs', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a1: TOP_CUT }, false)
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('')
  const presentation = { isFullscreen: false, columns: 150 }
  expect((await $.command.run({ ...COMMAND, args: '', presentation })).text).toContain('/tui fullscreen')
})

test("a subagent's transcript gets no dots, and the chat has them again after it", async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  expect(await resting($, { agentId: 'agent-1' })).toBe('')
  await clock.advance(SETTLED)
  expect((await buttons($, 'a1', TOP_CUT)).labels).toEqual([])
  await resting($)
  await clock.advance(SETTLED)
  expect(await resting($)).toBe('●○○')
})

test('/clear takes the dots away', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a1: TOP_CUT })
  await clock.advance(SETTLED)
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: { id: 's1' } })
  expect(await resting($)).toBe('')
})

test('of more dots than fit, those around the screen are drawn', () => {
  const dots = Array.from({ length: 20 }, (_, at) => ({ id: `u${at}`, text: '', answer: null, at }))
  const drawn = (first: number) => fitting(dots, { first, last: first }, 5).map(dot => dot.at)
  expect(drawn(0)).toEqual([0, 1, 2, 3, 4])
  expect(drawn(10)).toEqual([8, 9, 10, 11, 12])
  expect(drawn(19)).toEqual([15, 16, 17, 18, 19])
  expect(fitting(dots, null, 20)).toHaveLength(20)
  expect(fitting(dots, null, -3)).toEqual([])
})

test('a row that grows below leaves the buttons on the row at the top, a jump does not', () => {
  const carrier = new Carrier()
  carrier.report('tool', TOP_CUT)
  carrier.report('a1', { first: 0, last: 1, of: 2 })
  carrier.settle('a1')
  expect(carrier.id).toBe('tool')
  carrier.report('a1', { first: 0, last: 2, of: 3 })
  carrier.settle('a1')
  expect(carrier.id).toBe('tool')

  carrier.leave()
  carrier.report('a1', { first: 0, last: 1, of: 3 })
  carrier.settle('a1')
  expect(carrier.id).toBe('a1')
})

test('a jump there and back finds the row at the top again', () => {
  const carrier = new Carrier()
  for (const [top, end] of [['u1', 'a1'], ['u2', 'a2'], ['u1', 'a1']] as const) {
    carrier.report(top, WHOLE)
    carrier.report(end, END_CUT)
    carrier.settle(top)
    expect(carrier.id).toBe(top)
  }
})

test('what is lit ends at the row the screen cuts', () => {
  const trail = new Trail()
  trail.load(CHAT)
  trail.arrive('u3') // a skill command: it never reports itself, nor that it left
  trail.report('u1', WHOLE)
  trail.report('a1', END_CUT)
  expect(trail.span()).toEqual({ first: 0, last: 0 })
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
  const up = () => trail.nearest(trail.dots, -1, trail.span()?.first ?? 0)?.id
  trail.report('u3', null)
  trail.report('a3', TOP_CUT)
  expect(up()).toBe('u3')
  trail.report('u3', WHOLE)
  trail.report('a3', WHOLE)
  trail.report('a2', null)
  expect(up()).toBe('u2')
  expect(trail.nearest(trail.dots, 1, 2)).toBeUndefined()
  expect(trail.nearest(trail.dots, 1, 0)?.id).toBe('u2')
})

test('a skill command, whose row never reports, does not hold the steps up', () => {
  const trail = new Trail()
  trail.load(CHAT)
  const up = () => trail.nearest(trail.dots, -1, trail.span()?.first ?? 0)?.id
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

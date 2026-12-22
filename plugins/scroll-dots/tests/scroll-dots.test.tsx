import type { SessionMessage } from 'claude-code'
import type { TestBody } from 'claude-code/testing'
import { expect, mock, test } from 'claude-code/testing'

type On = Parameters<typeof mock.clock>[0]
type Kit = Parameters<TestBody>[0]

const SETTLED = 100 // past the wait the mod groups redraws by
const PANE = {
  plugin: 'scroll-dots',
  component: 'Pane',
  requestId: 'scroll-dots',
  surface: 'terminal',
  viewport: { columns: 150, rows: 45, isFullscreen: true },
  props: {
    title: 'Prompts',
    isFocused: false,
    bodyColumns: 22,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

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
  const asked = { opens: 0, closes: 0, reads: 0 }
  const clock = mock.clock(on)
  mock.store(on, stored)
  on('session.messages', () => {
    asked.reads += 1
    return { value: chat() }
  })
  on('ui.open', () => {
    asked.opens += 1
    return { value: { isPlaced: true } }
  })
  on('ui.close', () => {
    asked.closes += 1
    return { value: undefined }
  })
  on('ui.panes', () => ({
    value: asked.opens > asked.closes ? [{ id: 'scroll-dots', title: 'Prompts', isShown: true, isFocused: false, isPlaced: true }] : [],
  }))
  return { asked, clock }
}

const VISIBLE = { first: 0, last: 1, of: 2 }

/** Draws transcript rows as the surface does: on screen, or outside it. */
async function draw($: Kit, rows: Record<string, boolean>, isFullscreen = true) {
  for (const [requestId, isShown] of Object.entries(rows)) {
    const site = {
      plugin: 'scroll-dots',
      surface: 'terminal',
      requestId,
      viewport: { columns: 150, rows: 45, isFullscreen },
    } as const
    const onScreen = isShown ? VISIBLE : null
    const ui = requestId.startsWith('u')
      ? await $.ui.mount({
          ...site,
          component: 'UserMessage',
          props: { text: requestId, origin: { kind: 'composer' }, isExpanded: false, onScreen },
        })
      : await $.ui.mount({
          ...site,
          component: 'AssistantMessage',
          props: { text: requestId, isFirstOfReply: true, onScreen },
        })
    await ui.unmount()
  }
}

/** The pane's rows as text, a lit dot as ●. */
async function pane($: Kit): Promise<string[]> {
  const ui = await $.ui.mount(PANE)
  const rows = await ui.findAll({ type: 'Text', text: /^[●○] / })
  await ui.unmount()
  return rows.map(found => found.text)
}

test('one dot per prompt, those on screen lit', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { u1: false, a1: true, u2: true, a2: false, u3: false, a3: false })
  await clock.advance(SETTLED)
  expect(await pane($)).toEqual(['● first prompt with two lines', '● second prompt', '○ third prompt'])
})

// The kit has no transcript to scroll and refuses `$.ui.scroll`, so this shows
// that a press asks for it; where it lands is seen only in a live session
test('a press asks for the jump', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a3: true })
  await clock.advance(SETTLED)
  const ui = await $.ui.mount(PANE)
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
  await draw($, { u3: true, a3: true })
  await clock.advance(SETTLED)
  // u3 and a3 are unmounted by the jump and report nothing
  await draw($, { u1: true, a1: true, u2: false })
  await clock.advance(SETTLED)
  expect(await pane($)).toEqual(['● first prompt with two lines', '○ second prompt', '○ third prompt'])
})

test('a run of tool calls with no message on screen keeps the last lit dot', async ($, on) => {
  const { clock } = engine(on)
  await draw($, { a2: true })
  await clock.advance(SETTLED)
  await draw($, { a2: false })
  await clock.advance(SETTLED)
  expect(await pane($)).toEqual(['○ first prompt with two lines', '● second prompt', '○ third prompt'])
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
  await draw($, { u1: true })
  await clock.advance(SETTLED)
  expect(await pane($)).toEqual([
    '● <div> is not centered, why?',
    '○ /code:code-sweep src/ only',
    '○ /init',
    '○ a log explain this',
  ])
})

test('a new prompt adds a dot, and a row the session does not hold is asked for once', async ($, on) => {
  let chat = CHAT.slice(0, 2)
  const { asked, clock } = engine(on, () => chat)
  await draw($, { u1: true, a1: true })
  await clock.advance(SETTLED)
  expect(await pane($)).toHaveLength(1)

  chat = CHAT.slice(0, 3)
  await draw($, { u2: true })
  await clock.advance(SETTLED)
  expect(await pane($)).toHaveLength(2)

  const { reads } = asked
  for (const isShown of [true, false, true]) {
    await draw($, { 'u-compacted': isShown })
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
  await draw($, { u1: true })
  await clock.advance(SETTLED)
  isBound = true
  await draw($, { u1: true })
  await clock.advance(SETTLED)
  expect(await pane($)).toHaveLength(3)
})

test('the pane opens by itself once, in the fullscreen terminal alone', async ($, on) => {
  const { asked, clock } = engine(on)
  await draw($, { u1: true }, false)
  await clock.advance(SETTLED)
  expect(asked.opens).toBe(0)

  await draw($, { u1: true, a1: true })
  await clock.advance(SETTLED)
  await draw($, { u2: true })
  await clock.advance(SETTLED)
  expect(asked.opens).toBe(1)
})

test('/dots hides the pane, the next session keeps it hidden, /dots brings it back', async ($, on) => {
  const { asked, clock } = engine(on, () => CHAT, { isClosed: true })
  await draw($, { u1: true })
  await clock.advance(SETTLED)
  expect(asked.opens).toBe(0)

  const run = () =>
    $.command.run({
      command: 'dots',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: true, columns: 150 },
    })
  expect((await run()).text).toBeUndefined()
  expect(asked.opens).toBe(1)
  expect((await run()).text).toBe('Hidden. /dots brings them back.')
  expect(asked.closes).toBe(1)
})

test('/clear empties the pane', async ($, on) => {
  const { clock } = engine(on)
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  await draw($, { u1: true })
  await clock.advance(SETTLED)
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: { id: 's1' } })
  const ui = await $.ui.mount(PANE)
  expect((await ui.find({ type: 'Text' }))?.text).toBe('No prompts yet')
  await ui.unmount()
})

test('off the fullscreen layout the pane says what it needs', async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({ ...PANE, viewport: { columns: 150, rows: 45, isFullscreen: false } })
  expect((await ui.find({ type: 'Text' }))?.text).toContain('/tui fullscreen')
  await ui.unmount()
})

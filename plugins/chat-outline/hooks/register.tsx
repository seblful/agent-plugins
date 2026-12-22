import { atom, read, update } from 'claude-code'
import type { EngineInterface, OnScreen, Register, RenderElement, RenderInput } from 'claude-code'

import type { Rail } from '../types'
import { Carrier, SPINNER } from './carrier'
import { columnOf, drawButtons, drawCards, drawDots, GUTTER } from './column'
import type { Table } from './column'
import { Trail } from './trail'

const SETTLE_MS = 30 // one scroll redraws several rows; read them together
const TRIES = 10 // of a write Claude Code refuses
const PLACINGS = 3 // tries to find where a late prompt stands
const MAX_ROWS = 4096 // the most `$.session.messages` returns
const FOOT = 7 // rows under the chat, until the band above the prompt tells them

const NEEDS_FULLSCREEN = 'The dots need the fullscreen layout: /tui fullscreen'
const NO_DOTS = 'The dots come with your second prompt, once the chat is taller than the screen.'
const HOW_TO = 'Click a dot to go to its prompt, again for the answer. Alt+↑/↓ step, /outline <text> searches.'
const PERSON = new Set<string>(['composer', 'bridge', 'slack-ping']) // the origins of a prompt a person sent
const ROWS = ['UserMessage', 'AssistantMessage', 'ToolUse', 'ToolResult', 'ToolGroup', 'CommandOutput', 'TurnDuration', 'InfoNotice', 'Placed'] as const
type Row = RenderInput<(typeof ROWS)[number], 'terminal'>

const dots = atom({ plugin: 'chat-outline', key: 'dots' } as const, [], { shape: 'dots-3' }) // those drawn
const onScreen = atom({ plugin: 'chat-outline', key: 'onScreen' } as const, null, { shape: 'span-1' })
const rail = atom({ plugin: 'chat-outline', key: 'rail' } as const, null, { shape: 'rail-3' })
const isHidden = atom({ plugin: 'chat-outline', key: 'isHidden' } as const, false, { shape: 'isHidden-1' })

// This load's own: a reload starts them over
const trail = new Trail()
let carrier = new Carrier()
const asked = new Set<string>()
// Prompts drawn in the chat, perhaps not in the message list
const unplaced = new Map<string, { text: string; tries: number }>()
// The fullscreen window's size, the rows of it under the chat, and what the chat shows
const chat = { windowRows: 0, columns: 0, foot: FOOT, isBandTaken: false, isScrolledBack: false, isWorking: false, isAgentViewed: false, isDetailed: false }
let search = ''
let isStale = false // the message list has grown
let isUnsaved = false // it was read, and the dots drawn are not yet its own
let isDue = false
// Whether the chat's own rows are drawn in full, as ctrl+o's transcript draws them; undefined until a row tells
let isVerbose: boolean | undefined
let isUnderlaid = false // Claude Code raises no underlay under reduced motion: the row then draws the dots itself

async function reread($: EngineInterface): Promise<void> {
  isStale = false
  try {
    const rows = await $.session.messages({ last: MAX_ROWS })
    trail.load(Array.isArray(rows) ? rows : [])
    isUnsaved = true
    for (const [id, prompt] of unplaced) {
      const later = trail.has(id) ? undefined : await $.session.messages({ after: id })
      const isPlaced = trail.has(id) || (Array.isArray(later) && trail.place(id, prompt.text, later[0]?.uuid ?? ''))
      // Refused for a moment, or for good: a row still waiting, one behind a compaction
      prompt.tries += 1
      if (isPlaced || prompt.tries === PLACINGS) unplaced.delete(id)
    }
  } catch {
    isStale = true // No session is bound yet; the next row drawn tries again
  }
}

function railNow(): Rail | null {
  const { id, isTopmost, isSure, lowest } = carrier
  if (!id || trail.dots.length < 2 || chat.isAgentViewed || chat.isDetailed) return null
  // Counted from the chat's end, a row's place is off by what stands in the band
  const isPlaceSure = isSure && (isTopmost || !chat.isBandTaken)
  // Scrolled up, the chat's first row goes to the prompt Claude Code pins there
  const pinned = chat.isScrolledBack ? 1 : 0
  return { id, isTopmost, isSure: isPlaceSure, height: chat.windowRows - chat.foot, pinned, columns: chat.columns, cards: lowest }
}

async function settle($: EngineInterface): Promise<void> {
  if (isStale) await reread($)
  if (isUnsaved) {
    await update($, dots, () => trail.matching(search))
    isUnsaved = false
  }
  carrier.settle(trail.top(), !chat.isScrolledBack, chat.isWorking, `${chat.columns}x${chat.windowRows}`)
  const span = trail.settle()
  // A write redraws the rows, and a row drawn settles again: an equal one would never end
  if (JSON.stringify(railNow()) !== JSON.stringify(await read($, rail))) await update($, rail, railNow)
  if (JSON.stringify(span) !== JSON.stringify(await read($, onScreen))) await update($, onScreen, () => span)
}

/** Tries again what Claude Code refuses for a moment: any write that falls while it draws a row. */
async function insist($: EngineInterface, act: () => Promise<unknown>, tries = TRIES): Promise<void> {
  try {
    await act()
  } catch (error) {
    if (tries === 0) throw error
    await $.clock.sleep(SETTLE_MS)
    await insist($, act, tries - 1)
  }
}

function settleSoon($: EngineInterface): void {
  if (isDue) return
  isDue = true
  $.clock.after(SETTLE_MS, async () => {
    isDue = false
    await insist($, () => settle($))
  })
}

/** Tells ctrl+o's transcript from the chat: it has another height, which nothing says, and no underlay. */
function noteExpanded(isExpanded: boolean): void {
  isVerbose = isExpanded && (isVerbose ?? true)
  chat.isDetailed = isExpanded && !isVerbose
}

/** A message's own id; any other row's with its kind, as a tool's call and its result share one. */
function rowIdOf(e: Row): string {
  return isMessage(e) ? e.requestId : `${e.component} ${e.requestId}`
}

function isMessage(e: Row): boolean {
  return e.component === 'UserMessage' || e.component === 'AssistantMessage'
}

/** Keeps what a row tells as it is drawn: where it stands, and that the message list has grown. */
function note(e: Row): void {
  const rowId = rowIdOf(e)
  const seen = e.props.onScreen
  const isPrompt = e.component === 'UserMessage' && PERSON.has(e.props.origin.kind)
  if ((isPrompt || e.component === 'TurnDuration') && e.props.isExpanded !== undefined) noteExpanded(e.props.isExpanded)
  if (seen !== undefined) carrier.report(rowId, seen)
  if (!isMessage(e)) return

  if (seen !== undefined) trail.report(rowId, seen)
  // Not in the last read: a new message, or one from before a compaction, which never
  // comes. Asked for once
  if (trail.has(rowId) || asked.has(rowId)) return
  asked.add(rowId)
  isStale = true
  if (isPrompt) unplaced.set(rowId, { text: e.props.text, tries: 0 })
}

/** Draws only the dots of the prompts that hold the text; all of them for ''. */
async function narrow($: EngineInterface, text: string): Promise<void> {
  search = text
  await insist($, () => update($, dots, () => trail.matching(search)))
}

async function hide($: EngineInterface, isHiding: boolean): Promise<void> {
  await $.store.set('isHidden', isHiding)
  await insist($, () => update($, isHidden, () => isHiding))
}

async function jump($: EngineInterface, rowId: string): Promise<void> {
  carrier.leave()
  const { deny } = await $.ui.scroll({ to: { requestId: rowId }, block: 'start' })
  if (deny) $.ui.toast(`Can't jump there: ${deny}`)
  else trail.arrive(rowId)
}

/** What of the dots this row holds, in a box laid over the whole chat; null for none of them. */
async function overlay($: EngineInterface, table: Table, rowId: string, seen: OnScreen): Promise<RenderElement | null> {
  const now = await read($, rail)
  if (now === null || (rowId !== now.id && rowId !== now.cards)) return null
  const column = columnOf(await read($, dots), await read($, onScreen), now.height)
  const isFromTop = rowId === now.id && now.isTopmost
  const { Box } = table
  return (
    <Box key="chat" position="absolute" {...(isFromTop ? { top: seen.first - now.pinned } : { bottom: seen.of - 1 - seen.last })} right={0} width={0} height={now.height}>
      {rowId === now.id && drawButtons(table, column, isUnderlaid && now.isSure, dot => jump($, trail.click(dot)))}
      {rowId === now.cards && drawCards(table, column, now.columns)}
    </Box>
  )
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'outline',
      description: 'Show or hide the dots beside the chat, one per prompt, or jump to a prompt by its text',
      argumentHint: '[text]',
      immediate: true, // a long turn is when there is most to scroll
    })
    const wasHidden = (await $.store.get('isHidden')) === true
    await insist($, () => update($, isHidden, () => wasHidden))
    return next(e)
  })

  // A resume, a clear, a branch or a rewind; after one refused, the same is read again
  on('session.load', async ($, e, next) => {
    const bound = await next(e)
    search = ''
    asked.clear()
    carrier = new Carrier()
    for (const [id, text] of trail.clear()) unplaced.set(id, { text, tries: 0 })
    isStale = true
    settleSoon($)
    return bound
  })

  on('command.run', { command: 'outline' }, async ($, e) => {
    const answer = (text: string) => ({ text, isTextDisplayOnly: true }) as const
    if (!e.presentation.isFullscreen) return answer(NEEDS_FULLSCREEN)

    const text = e.args.trim()
    if (!text) {
      const isHiding = !search && !(await read($, isHidden))
      await narrow($, '')
      await hide($, isHiding)
      if (isHiding) return answer('Hidden. /outline brings the dots back.')
      return answer(railNow() ? HOW_TO : NO_DOTS)
    }

    const found = trail.matching(text)
    const latest = found.at(-1)
    if (!latest) return answer(`No prompt holds "${text}".`)
    await narrow($, text)
    await hide($, false)
    trail.visited = latest.id
    await jump($, latest.id)
    // The jump leaves this command's own output below the screen
    const many = `The last of ${found.length} prompts with "${text}". Alt+↑ goes to the one before.`
    const report = `${found.length > 1 ? many : `The one prompt with "${text}".`} /outline shows all dots.`
    $.ui.toast(report)
    return answer(report)
  })

  // The chord is also bound to the diff panel's file list, which keeps ctrl+up and ctrl+down
  on('ui.key', { component: 'Prompt', key: ['up', 'down'], meta: true }, async ($, e, next) => {
    if (chat.windowRows === 0 || chat.isAgentViewed || e.ctrl || e.shift || trail.dots.length === 0) return next(e)
    const dot = trail.nearest(await read($, dots), e.key)
    if (!dot) return next({ ...e, action: e.key === 'up' ? 'scroll:top' : 'scroll:bottom' })
    trail.visited = dot.id
    await jump($, dot.id)
    return {}
  })

  // Draws nothing here: the band knows how much of the window is not the chat's
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface === 'terminal' && e.viewport?.isFullscreen) {
      const { isWorking, maxRows, view } = e.props
      const { rows } = e.viewport
      // The prompt and what is under it take of the lower half what the band may not
      const foot = Math.floor(rows / 2) - maxRows
      chat.windowRows = rows
      chat.foot = foot > 0 ? foot : FOOT
      chat.isScrolledBack = view.isScrolledBack === true
      chat.isWorking = isWorking
      chat.isAgentViewed = view.agentId !== undefined
      settleSoon($)
    }
    return next(e)
  })

  // Another mod's rows in the band are taken from the chat, and nothing tells how many
  on('ui.render', { component: 'AbovePromptList', surface: 'terminal' }, async ($, e, next) => {
    if (e.viewport?.isFullscreen) {
      chat.isBandTaken = e.props.hasSurvey || e.props.rows.length > 0
      settleSoon($)
    }
    return next(e)
  })

  on('ui.render', { component: ROWS }, async ($, e, next) => {
    if (e.surface !== 'terminal' || !e.viewport?.isFullscreen) return next(e)
    chat.columns = e.viewport.columns
    chat.windowRows ||= e.viewport.rows
    note(e)
    settleSoon($)

    const row = await next(e)
    if (await read($, isHidden)) return row
    const seen = e.props.onScreen
    const table = $.ui.resolve(e)
    const { Box } = table
    return (
      <Box flexDirection="column" paddingRight={GUTTER}>
        {row}
        {seen && (await overlay($, table, rowIdOf(e), seen))}
      </Box>
    )
  })

  on('ui.render', { component: 'Spinner', surface: 'terminal' }, async ($, e, next) => {
    const line = await next(e)
    const table = $.ui.resolve(e)
    const held = (await read($, isHidden)) ? null : await overlay($, table, SPINNER, { first: 0, last: 0, of: 1 })
    if (!held) return line
    const { Box } = table
    return (
      <Box flexDirection="column">
        {line}
        {held}
      </Box>
    )
  })

  // At rest the dots are drawn here, as text selected across a chat row would copy
  // them. Nothing here takes a click: under the pointer the row draws its buttons, and
  // where its place is a guess the row draws them all the time, so that the two agree
  on('ui.render', { component: 'Underlay' }, async ($, e, next) => {
    isUnderlaid = true
    if (chat.isDetailed) {
      // The chat itself after all: someone turned the verbose output on
      isVerbose = true
      chat.isDetailed = false
      settleSoon($)
    }
    if (chat.windowRows !== e.props.rows) {
      // The band is not drawn again for each row the window grows by
      chat.windowRows = e.props.rows
      settleSoon($)
    }
    const now = await read($, rail)
    if (!now?.isSure || (await read($, isHidden))) return next(e)
    const column = columnOf(await read($, dots), await read($, onScreen), now.height)
    const table = $.ui.resolve(e)
    const { Box } = table
    return (
      <Box position="absolute" top={column.offset} left={now.columns - GUTTER + 1} width={1}>
        {drawDots(table, column)}
      </Box>
    )
  })
}

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Carried, Dot, Span } from '../types'
import { Carrier, fitting } from './carrier'
import { Trail } from './trail'

const SETTLE_MS = 30 // one scroll redraws several rows; read them together
const TRIES = 10
const MAX_ROWS = 4096 // the most `$.session.messages` returns
const FOOT = 8 // rows the prompt box and a status line take: nothing tells a mod the chat's height
const MARGIN = 2 // rows kept free above and below the dots
const LABEL = 48 // columns, at most
const GUTTER = 3 // columns: the underlay draws a dot only with a blank on both sides

const NEEDS_FULLSCREEN = 'The dots need the fullscreen layout: /tui fullscreen'
const HOW_TO = 'Click a dot to go to its prompt, again for the answer. Alt+↑/↓ step, /outline <text> searches.'

const dots = atom({ plugin: 'chat-outline', key: 'dots' } as const, [], { shape: 'dots-2' }) // those drawn
const onScreen = atom({ plugin: 'chat-outline', key: 'onScreen' } as const, null, { shape: 'span-1' })
const search = atom({ plugin: 'chat-outline', key: 'search' } as const, '', { shape: 'search-1' })
const carrying = atom({ plugin: 'chat-outline', key: 'carrier' } as const, null, { shape: 'carrier-2' })
const isHidden = atom({ plugin: 'chat-outline', key: 'isHidden' } as const, false, { shape: 'isHidden-1' })

// This load's own: a reload starts them over
const trail = new Trail()
const carrier = new Carrier()
const asked = new Set<string>()
let isStale = false
let isDue = false
let isFullscreen = false
let isUnderlaid = false // Claude Code raises no underlay under reduced motion: the row then draws the dots itself
let isAgentViewed = false // a subagent's transcript is in the chat's place
let columns = 0 // the chat's
let visited = '' // the prompt last jumped to: a click on its dot goes on to the answer

async function settle($: EngineInterface): Promise<void> {
  if (isStale) {
    let rows
    isStale = false
    try {
      rows = await $.session.messages({ last: MAX_ROWS })
    } catch {
      isStale = true
      return // No session is bound yet; the next row drawn tries again
    }
    trail.load(Array.isArray(rows) ? rows : [])
    const text = await read($, search)
    await update($, dots, () => trail.matching(text))
  }

  carrier.settle(trail.top())
  const { id, isTopmost } = carrier
  const now: Carried | null = id && !isAgentViewed ? { id, isTopmost, columns, isAtEnd: carrier.isEnded(trail.end()) } : null
  if (JSON.stringify(now) !== JSON.stringify(await read($, carrying))) await update($, carrying, () => now)

  const before = await read($, onScreen)
  const span = trail.span() ?? before
  if (span?.first !== before?.first || span?.last !== before?.last) await update($, onScreen, () => span)
}

/** What is drawn of the dots, and the row of the first from the top of the chat. */
function layout(all: readonly Dot[], span: Span | null, windowRows: number) {
  const height = windowRows - FOOT
  const list = trail.dots.length < 2 ? [] : fitting(all, span, height - 2 * MARGIN)
  const marks = list.map((dot, at) => {
    const isLit = span !== null && dot.at >= span.first && dot.at <= span.last
    const isMore = (at === 0 && dot !== all[0]) || (at === list.length - 1 && dot !== all.at(-1))
    return { dot, glyph: isLit ? '●' : isMore ? '·' : '○', color: isLit ? 'claude' : 'promptBorder' } as const
  })
  return { marks, height, top: Math.floor((height - list.length) / 2) }
}

async function find($: EngineInterface, text: string): Promise<void> {
  await update($, search, () => text)
  await update($, dots, () => trail.matching(text))
}

async function hide($: EngineInterface, isHiding: boolean): Promise<void> {
  await $.store.set('isHidden', isHiding)
  await update($, isHidden, () => isHiding)
}

async function jump($: EngineInterface, rowId: string): Promise<void> {
  carrier.leave()
  const { deny } = await $.ui.scroll({ to: { requestId: rowId }, block: 'start' })
  if (deny) $.ui.toast(`Can't jump there: ${deny}`)
  else trail.arrive(rowId)
}

function settleSoon($: EngineInterface, tries = TRIES): void {
  if (isDue) return
  isDue = true
  $.clock.after(SETTLE_MS, async () => {
    isDue = false
    const wasStale = isStale
    try {
      await settle($)
    } catch (error) {
      if (tries === 0) throw error
      // Claude Code refuses a write that falls while it draws a row
      isStale ||= wasStale
      settleSoon($, tries - 1)
    }
  })
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'outline',
      description: 'Show or hide the dots beside the chat, one per prompt, or search the prompts',
      argumentHint: '[text]',
      immediate: true, // a long turn is when there is most to scroll
    })
    const wasHidden = (await $.store.get('isHidden')) === true
    await update($, isHidden, () => wasHidden)
    return next(e)
  })

  on('session.end', { reason: 'clear' }, async ($, e, next) => {
    trail.clear()
    carrier.clear()
    asked.clear()
    await find($, '')
    await update($, onScreen, () => null)
    return next(e)
  })

  on('command.run', { command: 'outline' }, async ($, e) => {
    const answer = (text: string) => ({ text, isTextDisplayOnly: true }) as const
    if (!e.presentation.isFullscreen) return answer(NEEDS_FULLSCREEN)

    const text = e.args.trim()
    const count = trail.matching(text).length
    if (text && count === 0) return answer(`No prompt holds "${text}".`)

    const isHiding = !text && !(await read($, search)) && !(await read($, isHidden))
    await find($, text)
    await hide($, isHiding)
    if (isHiding) return answer('Hidden. /outline brings the dots back.')
    return answer(text ? `${count} found. Alt+↑/↓ step through them, /outline shows all.` : HOW_TO)
  })

  // The chord is also bound to the diff panel's file list, which keeps ctrl+up and ctrl+down
  on('ui.key', { component: 'Prompt', key: ['up', 'down'], meta: true }, async ($, e, next) => {
    if (!isFullscreen || e.ctrl || e.shift || trail.dots.length === 0) return next(e)
    const span = trail.span() ?? (await read($, onScreen))
    const way = e.key === 'up' ? -1 : 1
    const dot = trail.nearest(await read($, dots), way, span?.first ?? trail.dots.length)
    if (dot) {
      visited = dot.id
      await jump($, dot.id)
      return {}
    }
    return next({ ...e, action: way === 1 ? 'scroll:bottom' : 'scroll:top' })
  })

  const ROWS = ['UserMessage', 'AssistantMessage', 'ToolUse', 'ToolResult', 'ToolGroup', 'CommandOutput', 'TurnDuration', 'InfoNotice'] as const
  on('ui.render', { component: ROWS }, async ($, e, next) => {
    if (e.surface !== 'terminal' || !e.viewport?.isFullscreen) return next(e)
    isFullscreen = true
    columns = e.viewport.columns
    const isMessage = e.component === 'UserMessage' || e.component === 'AssistantMessage'
    const rowId = isMessage ? e.requestId : `${e.component} ${e.requestId}`
    const seen = e.props.onScreen
    if (seen !== undefined) carrier.report(rowId, seen)
    if (isMessage) {
      if (seen !== undefined) trail.report(rowId, seen)
      // A row the last read did not hold: a new prompt or reply, or another
      // conversation. Asked for once, as rows from before a compaction never come
      if (!trail.has(rowId) && !asked.has(rowId)) {
        asked.add(rowId)
        isStale = true
      }
    }
    settleSoon($)

    const { Box, Button, Text } = $.ui.resolve(e)
    const row = await next(e)
    if (await read($, isHidden)) return row
    const alone = (
      <Box flexDirection="column" paddingRight={GUTTER}>
        {row}
      </Box>
    )
    if (!seen) return alone
    const chat = await read($, carrying)
    if (chat?.id !== rowId) return alone

    const { marks, height, top } = layout(await read($, dots), await read($, onScreen), e.viewport.rows)
    if (marks.length === 0) return alone
    const label = Math.min(LABEL, e.viewport.columns - 8)
    const screenTop = chat.isTopmost ? seen.first : seen.last + 1 - height
    const reveal = isUnderlaid ? ({ display: 'none', hover: { display: 'flex' } } as const) : {}

    return (
      <Box flexDirection="column" paddingRight={GUTTER}>
        {row}
        <Box key="dots" position="absolute" top={screenTop + top} right={0} width={GUTTER} height={marks.length}>
          <Box flexDirection="column" backgroundColor={isUnderlaid ? 'userMessageBackground' : undefined} {...reveal}>
            {marks.map(({ dot, glyph, color }) => {
              const press = async () => {
                const isAgain = visited === dot.id && trail.isShown(dot.id)
                visited = isAgain ? '' : dot.id
                await jump($, (isAgain && dot.answer) || dot.id)
              }
              const text = [...dot.text]
              return (
                <Box key={`row-${dot.id}`} height={1}>
                  <Button key={dot.id} label={dot.text} plain onPress={press}>
                    <Text color={color}>{` ${glyph} `}</Text>
                  </Button>
                  <Box position="absolute" top={0} right={GUTTER + 1} display="none" hover={{ display: 'flex' }} backgroundColor="userMessageBackground">
                    <Text> {text.length > label ? `${text.slice(0, label - 1).join('')}…` : dot.text} </Text>
                  </Box>
                </Box>
              )
            })}
          </Box>
        </Box>
      </Box>
    )
  })

  // At rest the dots are drawn here, as text selected across a chat row would copy
  // them. Nothing here takes a click: under the pointer the row draws its buttons
  on('ui.render', { component: 'Underlay' }, async ($, e, next) => {
    isUnderlaid = true
    if (isAgentViewed !== (e.props.view.agentId !== undefined)) {
      isAgentViewed = !isAgentViewed
      settleSoon($)
    }
    const chat = await read($, carrying)
    if (isAgentViewed || !chat || (await read($, isHidden))) return next(e)
    const { marks, top } = layout(await read($, dots), await read($, onScreen), e.props.rows)
    if (marks.length === 0) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    // Scrolled up, the chat starts a row lower, under the prompt Claude Code pins there
    return (
      <Box position="absolute" top={chat.isAtEnd ? top : top + 1} left={chat.columns - 2} width={1} flexDirection="column">
        {marks.map(({ glyph, color }) => (
          <Text color={color}>{glyph}</Text>
        ))}
      </Box>
    )
  })
}

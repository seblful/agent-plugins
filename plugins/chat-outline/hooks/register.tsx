import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Dot, Span } from '../types'
import { Trail } from './trail'

const PANE = { id: 'chat-outline', title: 'Outline', columns: 24 } // 24 is the narrowest dock
const SETTLE_MS = 60 // one scroll redraws several rows; read them together
const MAX_ROWS = 4096 // the most `$.session.messages` returns

const NEEDS_FULLSCREEN = 'The outline needs the fullscreen layout: /tui fullscreen'
const HOW_TO = 'Click a prompt to jump to it, again for the answer. Alt+↑/↓ step, /outline <text> searches.'

const dots = atom({ plugin: 'chat-outline', key: 'dots' } as const, [], { shape: 'dots-2' }) // those drawn
const onScreen = atom({ plugin: 'chat-outline', key: 'onScreen' } as const, null, { shape: 'span-1' })
const search = atom({ plugin: 'chat-outline', key: 'search' } as const, '', { shape: 'search-1' })

// This load's own: a reload starts them over
const trail = new Trail()
const asked = new Set<string>()
let isStale = false
let isDue = false
let canDock = false
let isOffered = false
let isReopened = false
let visited = '' // the prompt last jumped to: a click on its dot goes on to the answer

async function settle($: EngineInterface): Promise<void> {
  isDue = false
  if (isStale) {
    let rows
    try {
      rows = await $.session.messages({ last: MAX_ROWS })
    } catch {
      return // No session is bound yet; the next row drawn tries again
    }
    isStale = false
    trail.load(Array.isArray(rows) ? rows : [])
    const text = await read($, search)
    await update($, dots, () => trail.matching(text))
  }

  if (canDock && !isOffered && trail.dots.length > 0) {
    isOffered = true
    if ((await $.store.get('isClosed')) !== true) await $.ui.open(PANE)
  }

  const before = await read($, onScreen)
  const span = trail.span() ?? before
  if (!span) return
  const hasMoved = span.first !== before?.first || span.last !== before.last
  if (hasMoved) await update($, onScreen, () => span)
  if (!hasMoved && !isReopened) return
  isReopened = false
  // With more dots than the pane is tall, the lit ones may be out of its view
  const lit = (await read($, dots)).filter(dot => isLit(dot, span))
  for (const dot of [lit.at(-1), lit[0]]) {
    if (dot) await $.ui.scroll({ in: PANE.id, to: { key: dot.id } })
  }
}

function isLit(dot: Dot, span: Span | null): boolean {
  return span !== null && dot.at >= span.first && dot.at <= span.last
}

async function find($: EngineInterface, text: string): Promise<void> {
  await update($, search, () => text)
  await update($, dots, () => trail.matching(text))
}

async function jump($: EngineInterface, rowId: string): Promise<void> {
  const { deny } = await $.ui.scroll({ to: { requestId: rowId }, block: 'start' })
  if (deny) $.ui.toast(`Can't jump there: ${deny}`)
  else trail.arrive(rowId)
}

function settleSoon($: EngineInterface): void {
  if (isDue) return
  isDue = true
  $.clock.after(SETTLE_MS, () => settle($))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'outline',
      description: 'Show or hide the list of your prompts beside the chat, or search it',
      argumentHint: '[text]',
      immediate: true, // a long turn is when there is most to scroll
    })
    return next(e)
  })

  on('session.end', { reason: 'clear' }, async ($, e, next) => {
    trail.clear()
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

    const isOpen = (await $.ui.panes()).some(pane => pane.id === PANE.id && pane.isPlaced)
    const isHiding = isOpen && !text && !(await read($, search))
    await $.store.set('isClosed', isHiding)
    if (isHiding) {
      await $.ui.close({ id: PANE.id })
      return answer('Hidden. /outline brings it back.')
    }

    await find($, text)
    await $.ui.open(PANE)
    isReopened = true
    settleSoon($)
    return answer(text ? `${count} found. Alt+↑/↓ step through them, /outline shows all.` : HOW_TO)
  })

  // The chord is also bound to the diff panel's file list, which keeps ctrl+up and ctrl+down
  on('ui.key', { component: 'Prompt', key: ['up', 'down'], meta: true }, async ($, e, next) => {
    if (!canDock || e.ctrl || e.shift || trail.dots.length === 0) return next(e)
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

  on('ui.close', { id: PANE.id }, async ($, e, next) => {
    if (e.origin.kind === 'person') {
      await $.store.set('isClosed', true)
      await find($, '')
    }
    return next(e)
  })

  on('ui.render', { component: ['UserMessage', 'AssistantMessage'] }, ($, e, next) => {
    if (e.surface === 'terminal' && e.viewport?.isFullscreen) canDock = true
    if (e.props.onScreen !== undefined) trail.report(e.requestId, e.props.onScreen)
    // A row the last read did not hold: a new prompt or reply, or another
    // conversation. Asked for once, as rows from before a compaction never come
    if (!trail.has(e.requestId) && !asked.has(e.requestId)) {
      asked.add(e.requestId)
      isStale = true
    }
    settleSoon($)
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE.id }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    if (e.surface === 'terminal' && e.viewport?.isFullscreen === false) {
      return <Text dimColor>{NEEDS_FULLSCREEN}</Text>
    }
    if (e.props.view.agentId) return <Text dimColor>The outline follows the main chat</Text>

    const list = await read($, dots)
    const span = await read($, onScreen)
    const text = await read($, search)
    if (list.length === 0) return <Text dimColor>No prompts yet</Text>

    return (
      <Box flexDirection="column">
        {text !== '' && (
          <Text dimColor wrap="truncate-end">
            {list.length} with "{text}"
          </Text>
        )}
        {list.map(dot => {
          const press = async () => {
            const isAgain = visited === dot.id && trail.isShown(dot.id)
            visited = isAgain ? '' : dot.id
            await jump($, (isAgain && dot.answer) || dot.id)
          }
          return (
            <Button key={dot.id} label={dot.text} plain onPress={press}>
              <Box>
                <Text wrap="truncate-end" dimColor={!isLit(dot, span)}>
                  {isLit(dot, span) ? <Text color="claude">●</Text> : '○'} {dot.text}
                </Text>
              </Box>
            </Button>
          )
        })}
      </Box>
    )
  })
}

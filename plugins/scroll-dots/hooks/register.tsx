import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { Trail } from './trail'

const PANE = { id: 'scroll-dots', title: 'Prompts', columns: 24 } // 24 is the narrowest dock
const SETTLE_MS = 60 // one scroll redraws several rows; read them together
const MAX_ROWS = 4096 // the most `$.session.messages` returns

const dots = atom({ plugin: 'scroll-dots', key: 'dots' } as const, [], { shape: 'dots-1' })
const onScreen = atom({ plugin: 'scroll-dots', key: 'onScreen' } as const, null, { shape: 'span-1' })

// This load's own: a reload starts them over
const trail = new Trail()
const asked = new Set<string>()
let isStale = false
let isDue = false
let canDock = false
let isOffered = false
let isReopened = false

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
    await update($, dots, () => trail.dots)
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
  for (const index of [span.last, span.first]) {
    const dot = trail.dots[index]
    if (dot) await $.ui.scroll({ in: PANE.id, to: { key: dot.id } })
  }
}

function settleSoon($: EngineInterface): void {
  if (isDue) return
  isDue = true
  $.clock.after(SETTLE_MS, () => settle($))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'dots', description: 'Show or hide the scroll dots beside the chat' })
    return next(e)
  })

  on('session.end', { reason: 'clear' }, async ($, e, next) => {
    trail.clear()
    asked.clear()
    await update($, dots, () => [])
    await update($, onScreen, () => null)
    return next(e)
  })

  on('command.run', { command: 'dots' }, async $ => {
    const isOpen = (await $.ui.panes()).some(pane => pane.id === PANE.id && pane.isPlaced)
    await $.store.set('isClosed', isOpen)
    if (isOpen) {
      await $.ui.close({ id: PANE.id })
      return { text: 'Hidden. /dots brings them back.', isTextDisplayOnly: true }
    }
    await $.ui.open(PANE)
    isReopened = true
    settleSoon($)
    return {}
  })

  on('ui.close', { id: PANE.id }, async ($, e, next) => {
    if (e.origin.kind === 'person') await $.store.set('isClosed', true)
    return next(e)
  })

  on('ui.render', { component: ['UserMessage', 'AssistantMessage'] }, ($, e, next) => {
    if (e.surface === 'terminal' && e.viewport?.isFullscreen) canDock = true
    if (e.props.onScreen !== undefined) trail.report(e.requestId, e.props.onScreen !== null)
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
      return <Text dimColor>Scroll dots need the fullscreen layout: /tui fullscreen</Text>
    }
    if (e.props.view.agentId) return <Text dimColor>Dots follow the main chat</Text>

    const list = await read($, dots)
    const span = await read($, onScreen)
    if (list.length === 0) return <Text dimColor>No prompts yet</Text>

    return (
      <Box flexDirection="column">
        {list.map((dot, index) => {
          const isLit = span !== null && index >= span.first && index <= span.last
          const jump = async () => {
            const { deny } = await $.ui.scroll({ to: { requestId: dot.id }, block: 'start' })
            if (deny) $.ui.toast(`Can't jump to that prompt: ${deny}`)
          }
          return (
            <Button key={dot.id} label={dot.text} plain onPress={jump}>
              <Box>
                <Text wrap="truncate-end" dimColor={!isLit}>
                  {isLit ? <Text color="claude">●</Text> : '○'} {dot.text}
                </Text>
              </Box>
            </Button>
          )
        })}
      </Box>
    )
  })
}

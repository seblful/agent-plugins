import type { Elements, RenderElement } from 'claude-code'

import type { Dot, Span } from '../types'

export const GUTTER = 3 // columns: the underlay draws a dot only with a blank on both sides

const MARGIN = 2 // rows kept free above and below the dots
const CARD_COLUMNS = 60 // at most
const CARD_ROWS = 5 // a border, two rows of prompt, one of reply

type Table = Pick<Elements['terminal'], 'Box' | 'Button' | 'Text'>

type Mark = { dot: Dot; glyph: '●' | '○' | '·'; color: 'claude' | 'promptBorder' }

// The dots drawn, and how far down a chat of `height` rows they start
type Column = { marks: readonly Mark[]; offset: number; height: number }

/** The dots that fit in so many rows, one to a row: those around the screen's own if not all do. */
export function fitting(dots: readonly Dot[], span: Span | null, rows: number): readonly Dot[] {
  if (dots.length <= rows) return dots
  const current = dots.findLastIndex(dot => dot.at <= (span?.first ?? Infinity))
  const from = Math.max(0, Math.min(dots.length - rows, current - Math.floor(rows / 2)))
  return dots.slice(from, from + Math.max(0, rows))
}

/** A dot to a row in the middle of the chat: ● on screen, ○ not, · at an end with more beyond. */
export function columnOf(dots: readonly Dot[], span: Span | null, height: number): Column {
  const drawn = fitting(dots, span, height - 2 * MARGIN)
  const marks = drawn.map((dot, at): Mark => {
    if (span && dot.at >= span.first && dot.at <= span.last) return { dot, glyph: '●', color: 'claude' }
    const hasMore = (at === 0 && dot !== dots[0]) || (at === drawn.length - 1 && dot !== dots.at(-1))
    return { dot, glyph: hasMore ? '·' : '○', color: 'promptBorder' }
  })
  return { marks, offset: Math.floor((height - marks.length) / 2), height }
}

/** The dots alone, a cell wide. */
export function drawDots({ Box, Text }: Table, { marks }: Column): RenderElement {
  return (
    <Box flexDirection="column">
      {marks.map(({ glyph, color }) => (
        <Text color={color}>{glyph}</Text>
      ))}
    </Box>
  )
}

/** The dots as buttons, each with a card that opens under the pointer, in a chat `columns` wide. */
export function drawButtons(table: Table, column: Column, columns: number, press: (dot: Dot) => Promise<void>): RenderElement {
  const { Box, Button, Text } = table
  return (
    <Box flexDirection="column">
      {column.marks.map(({ dot, glyph, color }, at) => {
        // The chat's last row holds Claude Code's own button to the bottom
        const isLow = column.offset + at + CARD_ROWS > column.height
        return (
          <Box key={`row-${dot.id}`} height={1}>
            <Button key={dot.id} label={dot.text} plain onPress={() => press(dot)}>
              <Text color={color}>{` ${glyph} `}</Text>
            </Button>
            <Box
              position="absolute"
              {...(isLow ? { bottom: -1 } : { top: -1 })}
              right={GUTTER}
              backgroundColor="userMessageBackground"
              display="none"
              hover={{ display: 'flex' }}
            >
              {drawCard(table, dot, Math.min(CARD_COLUMNS, columns - 2 * GUTTER))}
            </Box>
          </Box>
        )
      })}
    </Box>
  )
}

function drawCard({ Box, Text }: Table, dot: Dot, columns: number): RenderElement {
  const room = columns - 4 // a border and a blank on both sides
  const longest = Math.max([...dot.text].length, [...dot.reply].length)
  return (
    <Box width={Math.min(room, longest) + 4} paddingX={1} flexDirection="column" borderStyle="round" borderColor="promptBorder">
      <Text color="text" maxLines={2}>
        {dot.text}
      </Text>
      {dot.reply !== '' && (
        <Text dimColor wrap="truncate-end">
          {dot.reply}
        </Text>
      )}
    </Box>
  )
}

import type { Elements, RenderElement } from 'claude-code'

import type { Dot, Span } from '../types'

export const GUTTER = 3 // columns: the underlay draws a dot only with a blank on both sides

const MARGIN = 2 // rows kept free above and below the dots
const CARD_COLUMNS = 60 // at most
const CARD_ROWS = 5 // a border, two rows of prompt, one of reply

export type Table = Pick<Elements['terminal'], 'Box' | 'Button' | 'Text'>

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

/**
 * The dots as buttons, each in another color under the pointer. Those drawn elsewhere at rest
 * lie over blank ones: a chat scrolled under a resting pointer shows it nothing new, and is
 * still clicked.
 */
export function drawButtons(table: Table, { marks, offset }: Column, isDrawnBelow: boolean, press: (dot: Dot) => Promise<void>): RenderElement {
  const { Box, Button, Text } = table
  return (
    <Box key="dots" position="absolute" top={offset} right={0} width={GUTTER} height={marks.length} flexDirection="column" overflow="hidden">
      {marks.map(({ dot, glyph, color }) => (
        <Box key={`row-${dot.id}`} width={GUTTER} height={1} hover={{ scope: dot.id }}>
          {isDrawnBelow && (
            <Button key={`blank-${dot.id}`} label={dot.text} plain onPress={() => press(dot)}>
              <Text>{' '.repeat(GUTTER)}</Text>
            </Button>
          )}
          {/* A button with a Box in it is not inverted under the pointer, but barred at its left: that column is cut off */}
          <Box
            position="absolute"
            left={-1}
            width={GUTTER + 1}
            {...(isDrawnBelow ? { display: 'none', hover: { scope: dot.id, display: 'flex' } } : {})}
          >
            <Button key={dot.id} label={dot.text} plain onPress={() => press(dot)}>
              <Box>
                <Text color={color} hover={{ scope: dot.id, color: 'suggestion' }}>{` ${glyph} `}</Text>
              </Box>
            </Button>
          </Box>
        </Box>
      ))}
    </Box>
  )
}

/** The dots' cards, each of which shows while the pointer is on its button, in whichever row that is. */
export function drawCards(table: Table, { marks, offset, height }: Column, columns: number): RenderElement[] {
  const { Box } = table
  return marks.map(({ dot }, at) => {
    const row = offset + at
    // The chat's last row holds Claude Code's own button to the bottom
    const isLow = row + CARD_ROWS > height
    return (
      <Box
        key={`card-${dot.id}`}
        position="absolute"
        {...(isLow ? { bottom: height - row - 2 } : { top: row - 1 })}
        right={GUTTER}
        display="none"
        hover={{ scope: dot.id, display: 'flex' }}
      >
        {drawCard(table, dot, Math.min(CARD_COLUMNS, columns - 2 * GUTTER))}
      </Box>
    )
  })
}

function drawCard({ Box, Text }: Table, dot: Dot, columns: number): RenderElement {
  const room = columns - 4 // a border and a blank on both sides
  const length = [...dot.text].length
  const width = Math.min(room, Math.max(length, [...dot.reply].length)) + 4
  const rows = 2 + (length > room ? 2 : 1) + (dot.reply === '' ? 0 : 1)
  return (
    <Box width={width}>
      {/* Blanks, or the chat's text would show between the card's own and touch its border */}
      <Box position="absolute" left={-1} flexDirection="column">
        {Array.from({ length: rows }, () => (
          <Text>{' '.repeat(width + 1)}</Text>
        ))}
      </Box>
      <Box width={width} paddingX={1} flexDirection="column" borderStyle="round" borderColor="promptBorder">
        <Text maxLines={2}>{dot.text}</Text>
        {dot.reply !== '' && (
          <Text dimColor wrap="truncate-end">
            {dot.reply}
          </Text>
        )}
      </Box>
    </Box>
  )
}

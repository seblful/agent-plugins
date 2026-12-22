import type { Elements, RenderElement } from 'claude-code'

import type { Dot, Rail, Span } from '../types'

export const GUTTER = 3 // columns: the underlay draws a dot only with a blank on both sides

const MARGIN = 2 // rows kept free above and below the dots
const CARD_COLUMNS = 60 // at most
const GROUP_LINES = 3 // the prompts a group's card shows

export type Table = Pick<Elements['terminal'], 'Box' | 'Button' | 'Text'>

// A row of the column: a prompt's dot, or one mark for a group of them
type Mark = { first: Dot; dots: readonly Dot[]; glyph: '●' | '○' | '⋮'; color: 'claude' | 'promptBorder' }

// The rows drawn, and how far down a chat of `height` rows they start
type Column = { marks: readonly Mark[]; offset: number; height: number }

function split(dots: readonly Dot[], parts: number): (readonly Dot[])[] {
  const start = (part: number) => Math.floor((part * dots.length) / parts)
  return Array.from({ length: parts }, (_, part) => dots.slice(start(part), start(part + 1)))
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** How many of the rows take a dot each once the dots do not fit; the others are for groups, if there is room for any. */
function singles(rows: number): number {
  return rows < 4 ? Math.max(0, rows) : Math.ceil(rows / 2)
}

/**
 * The first dot with a row of its own. While the screen is among them they stay, and so does
 * the dot under the pointer for its second click; else they come to be around the screen.
 */
export function openFrom(dots: readonly Dot[], span: Span | null, height: number, before: number): number {
  const count = singles(height - 2 * MARGIN)
  const current = dots.findLastIndex(dot => dot.at <= (span?.first ?? Infinity))
  const isAmong = current >= before && current < before + count
  return clamp(isAmong ? before : current - Math.floor(count / 2), 0, Math.max(0, dots.length - count))
}

/** The dots in so many rows: if they do not fit, one each from `from` on, and those above and below in even groups. */
export function grouped(dots: readonly Dot[], rows: number, from: number): readonly (readonly Dot[])[] {
  if (dots.length <= rows) return dots.map(dot => [dot])
  const count = singles(rows)
  const near = dots.slice(from, from + count)
  if (count === Math.max(0, rows)) return split(near, near.length)
  const groups = rows - count
  const above = from
  const below = dots.length - count - from
  // On both sides at least one, and no more than there are dots
  const share = Math.round((groups * above) / (above + below))
  const groupsAbove = clamp(share, Math.max(Math.min(above, 1), groups - below), Math.min(above, groups - Math.min(below, 1)))
  return [...split(dots.slice(0, from), groupsAbove), ...split(near, near.length), ...split(dots.slice(from + count), groups - groupsAbove)]
}

/** The column in the middle of the chat: ● on screen, ○ not, ⋮ a group. */
export function columnOf(dots: readonly Dot[], span: Span | null, { height, from }: Pick<Rail, 'height' | 'from'>): Column {
  const marks = grouped(dots, height - 2 * MARGIN, from).flatMap((group): Mark[] => {
    const [first] = group
    if (!first) return []
    const isOnScreen = span !== null && group.some(dot => dot.at >= span.first && dot.at <= span.last)
    const glyph = group.length > 1 ? '⋮' : isOnScreen ? '●' : '○'
    return [{ first, dots: group, glyph, color: isOnScreen ? 'claude' : 'promptBorder' }]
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
 * lie over empty ones: a chat scrolled under a resting pointer shows it nothing new, and is
 * still clicked. Empty, not blank: blanks would cut a hole into a picture as wide as the chat.
 */
export function drawButtons(table: Table, { marks, offset }: Column, isDrawnBelow: boolean, press: (dot: Dot) => Promise<void>): RenderElement {
  const { Box, Button, Text } = table
  return (
    <Box key="dots" position="absolute" top={offset} right={0} width={GUTTER} height={marks.length} flexDirection="column" overflow="hidden">
      {marks.map(({ first, glyph, color }) => (
        <Box key={`row-${first.id}`} width={GUTTER} height={1} hover={{ scope: first.id }}>
          {/* A button with a Box in it is not inverted under the pointer, but barred at its left: that
              column is cut off, with the text an empty button needs, or it would draw its label */}
          {isDrawnBelow && (
            <Box position="absolute" left={-2}>
              <Button key={`empty-${first.id}`} label={first.text} plain onPress={() => press(first)}>
                <Box width={GUTTER + 1}>
                  <Text>○</Text>
                </Box>
              </Button>
            </Box>
          )}
          <Box
            position="absolute"
            left={-1}
            width={GUTTER + 1}
            {...(isDrawnBelow ? { display: 'none', hover: { scope: first.id, display: 'flex' } } : {})}
          >
            <Button key={first.id} label={first.text} plain onPress={() => press(first)}>
              <Box>
                <Text color={color} hover={{ scope: first.id, color: 'suggestion' }}>{` ${glyph} `}</Text>
              </Box>
            </Button>
          </Box>
        </Box>
      ))}
    </Box>
  )
}

type Line = { text: string; rows: number; isDim: boolean }

/** What a card says: the prompt and how the reply starts, or how many prompts a group has and how the first ones start. */
function linesOf({ first, dots }: Mark, room: number): Line[] {
  if (dots.length > 1) {
    const starts = dots.slice(0, GROUP_LINES).map(({ text }) => ({ text, rows: 1, isDim: false }))
    return [{ text: `${dots.length} prompts`, rows: 1, isDim: true }, ...starts]
  }
  const prompt = { text: first.text, rows: [...first.text].length > room ? 2 : 1, isDim: false }
  return first.reply ? [prompt, { text: first.reply, rows: 1, isDim: true }] : [prompt]
}

/** The cards, each of which shows while the pointer is on its button, in whichever row that is. */
export function drawCards(table: Table, { marks, offset, height }: Column, columns: number): RenderElement[] {
  const { Box } = table
  const room = Math.min(CARD_COLUMNS, columns - 2 * GUTTER) - 4 // a border and a blank on both sides
  return marks.map((mark, at) => {
    const { id } = mark.first
    const row = offset + at
    const lines = linesOf(mark, room)
    const rows = lines.reduce((sum, line) => sum + line.rows, 2)
    // The chat's last row holds Claude Code's own button to the bottom
    const isLow = row + rows > height
    return (
      <Box
        key={`card-${id}`}
        position="absolute"
        {...(isLow ? { bottom: height - row - 2 } : { top: row - 1 })}
        right={GUTTER}
        display="none"
        hover={{ scope: id, display: 'flex' }}
      >
        {drawCard(table, lines, rows, room)}
      </Box>
    )
  })
}

function drawCard({ Box, Text }: Table, lines: readonly Line[], rows: number, room: number): RenderElement {
  const width = Math.min(room, Math.max(...lines.map(({ text }) => [...text].length))) + 4
  return (
    <Box width={width}>
      {/* Blanks, or the chat's text would show between the card's own and touch its border */}
      <Box position="absolute" left={-1} flexDirection="column">
        {Array.from({ length: rows }, () => (
          <Text>{' '.repeat(width + 1)}</Text>
        ))}
      </Box>
      <Box width={width} paddingX={1} flexDirection="column" borderStyle="round" borderColor="promptBorder">
        {lines.map(line => (
          <Text dimColor={line.isDim} maxLines={line.rows}>
            {line.text}
          </Text>
        ))}
      </Box>
    </Box>
  )
}

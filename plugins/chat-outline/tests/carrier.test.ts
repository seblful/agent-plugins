import type { OnScreen } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { Carrier } from '../hooks/carrier'
import { END_CUT, TOP_CUT, WHOLE } from './fixtures'

test('while Claude works the spinner is the lowest, at the foot alone', () => {
  const carrier = new Carrier()
  carrier.report('u2', WHOLE)
  carrier.report('a2', WHOLE)
  carrier.settle('u2', { isAtFoot: true })
  expect(carrier.holders).toEqual(['a2'])
  carrier.settle('u2', { isAtFoot: true, isWorking: true })
  expect(carrier.holders).toEqual(['Spinner'])
  carrier.settle('u2', { isAtFoot: false, isWorking: true })
  expect(carrier.holders).toEqual(['a2'])
})

test('the row cut at the top holds the buttons too, until a jump leaves it', () => {
  const carrier = new Carrier()
  carrier.report('tool', TOP_CUT)
  carrier.report('a1', { first: 0, last: 1, of: 2 })
  carrier.settle('a1', { isAtFoot: true })
  expect(carrier.holders).toEqual(['tool', 'a1'])
  carrier.report('a1', { first: 0, last: 2, of: 3 })
  carrier.settle('a1', { isAtFoot: true })
  expect(carrier.holders).toEqual(['tool', 'a1'])

  carrier.leave()
  carrier.report('a1', { first: 0, last: 3, of: 4 })
  carrier.settle('a1', { isAtFoot: true })
  expect(carrier.holders).toEqual(['a1'])
})

test('a row that grows above the screen leaves the last row the lowest', () => {
  const carrier = new Carrier()
  carrier.report('a1', TOP_CUT)
  carrier.report('a2', END_CUT)
  carrier.settle('', { isAtFoot: false })
  carrier.report('a1', { first: 5, last: 10, of: 11 })
  carrier.settle('', { isAtFoot: false })
  expect(carrier.holders).toEqual(['a1', 'a2'])
})

test('a jump there and back finds the row at the edge again', () => {
  const carrier = new Carrier()
  for (const [top, end] of [['u1', 'a1'], ['u2', 'a2'], ['u1', 'a1']] as const) {
    carrier.report(top, WHOLE)
    carrier.report(end, END_CUT)
    carrier.settle(top, { isAtFoot: false })
    expect(carrier.holders.at(-1)).toBe(end)
  }
})

test('the foot of the chat has no row cut below, whatever the last report said', () => {
  const carrier = new Carrier()
  carrier.report('a1', END_CUT)
  carrier.settle('', { isAtFoot: false })
  expect(carrier.holders).toEqual(['a1'])
  // The band's word of the foot can come after the rows'
  carrier.settle('', { isAtFoot: true })
  expect(carrier.holders).toEqual([])
  carrier.settle('', { isAtFoot: false })
  expect(carrier.holders).toEqual(['a1'])
})

test('a row that leaves the screen gives the buttons up', () => {
  const carrier = new Carrier()
  carrier.report('a1', TOP_CUT)
  carrier.report('u2', WHOLE)
  carrier.settle('', { isAtFoot: false })
  expect(carrier.holders).toEqual(['a1', 'u2'])
  carrier.report('a1', null)
  carrier.settle('u2', { isAtFoot: false })
  expect(carrier.holders).toEqual(['u2'])
})

test('the lowest row is the newest, but for those that come in at the top', () => {
  const carrier = new Carrier()
  const lowest = (rows: Record<string, OnScreen>, size: string) => {
    for (const [id, seen] of Object.entries(rows)) carrier.report(id, seen)
    carrier.settle('u2', { isAtFoot: true, size })
    return carrier.holders.at(-1)
  }
  expect(lowest({ a1: TOP_CUT, u2: WHOLE }, '80x24')).toBe('u2')
  expect(lowest({ a2: WHOLE }, '80x24')).toBe('a2')
  // The chat got shorter, and the window then taller
  expect(lowest({ a1: WHOLE, u1: TOP_CUT }, '80x24')).toBe('a2')
  expect(lowest({ u1: WHOLE, a0: WHOLE }, '80x40')).toBe('a2')
  expect(lowest({ u3: WHOLE }, '80x40')).toBe('u3')
})

test('rows scrolled in from above stay above, however often they report', () => {
  const carrier = new Carrier()
  carrier.report('a1', TOP_CUT)
  carrier.report('u2', WHOLE)
  carrier.report('a2', END_CUT)
  carrier.settle('a1', { isAtFoot: false })
  expect(carrier.holders.at(-1)).toBe('a2')
  carrier.report('a1', WHOLE)
  carrier.report('u1', END_CUT)
  carrier.report('u1', WHOLE)
  carrier.report('a2', null)
  carrier.settle('u1', { isAtFoot: false })
  expect(carrier.holders).toEqual(['u2'])
  carrier.report('a2', WHOLE)
  carrier.settle('u1', { isAtFoot: false })
  expect(carrier.holders.at(-1)).toBe('a2')
})

test('a far jump to the foot forgets the row that was cut at the top', () => {
  const carrier = new Carrier()
  carrier.report('a1', TOP_CUT)
  carrier.settle('', { isAtFoot: false })
  carrier.report('u3', WHOLE)
  carrier.settle('u3', { isAtFoot: true })
  expect(carrier.holders).toEqual(['u3'])
})

test('with an echo on screen the rows that may be the lowest next draw the dots too: they do not blink', () => {
  const carrier = new Carrier()
  for (const id of ['a1', 'u2', 'a2', 'u3']) carrier.report(id, id === 'a1' ? TOP_CUT : WHOLE)
  carrier.settle('a1', { isAtFoot: false })
  expect(carrier).toMatchObject({ holders: ['a1', 'u3'], isCovered: false })
  carrier.settle('a1', { isAtFoot: false, isEchoOnScreen: true })
  expect(carrier).toMatchObject({ holders: ['a1', 'u2', 'a2', 'u3'], isCovered: true })
  carrier.report('u3', null)
  carrier.settle('a1', { isAtFoot: false, isEchoOnScreen: true })
  expect(carrier.holders).toEqual(['a1', 'u2', 'a2'])
})

test('the row a command has while it starts is not kept: it goes without a report', () => {
  const carrier = new Carrier()
  carrier.report('a1', TOP_CUT)
  carrier.report('a2', WHOLE)
  carrier.report('placeholder', WHOLE)
  carrier.report('CommandOutput c1', WHOLE)
  carrier.settle('a1', { isAtFoot: true })
  carrier.report('CommandOutput c1', null)
  carrier.settle('a1', { isAtFoot: false, isEchoOnScreen: true })
  expect(carrier.holders).toEqual(['a1', 'a2'])
})

test('a row clicked open is filled over the dots until it is closed or gone; in a verbose chat none is', () => {
  const carrier = new Carrier()
  carrier.report('a1', TOP_CUT)
  carrier.report('ToolResult t1', WHOLE, true)
  carrier.settle('a1', { isAtFoot: true })
  expect(carrier.isCovered).toBe(true)
  carrier.settle('a1', { isAtFoot: true, isVerbose: true })
  expect(carrier.isCovered).toBe(false)
  carrier.report('ToolResult t1', WHOLE)
  carrier.settle('a1', { isAtFoot: true })
  expect(carrier.isCovered).toBe(false)
  carrier.report('ToolResult t1', WHOLE, true)
  carrier.report('ToolResult t1', null, true)
  carrier.settle('a1', { isAtFoot: true })
  expect(carrier.isCovered).toBe(false)
})

test("a command's output has its echo above it", () => {
  const carrier = new Carrier()
  carrier.report('CommandOutput c1', WHOLE)
  carrier.settle(undefined, { isAtFoot: true })
  expect(carrier.isCovered).toBe(true)
  carrier.report('CommandOutput c1', null)
  carrier.report('u2', WHOLE)
  carrier.settle('u2', { isAtFoot: true })
  expect(carrier.isCovered).toBe(false)
})

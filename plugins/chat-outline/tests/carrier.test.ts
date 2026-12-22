import type { OnScreen } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { Carrier } from '../hooks/carrier'
import { END_CUT, TOP_CUT, WHOLE } from './fixtures'

test("at the foot, a notice of Claude Code's under the last row leaves its place a guess", () => {
  const carrier = new Carrier()
  carrier.report('u2', WHOLE)
  carrier.report('a2', WHOLE)
  carrier.settle('u2', { isAtFoot: true })
  expect(carrier).toMatchObject({ id: 'a2', isSure: true })
  carrier.settle('u2', { isAtFoot: true, endsInNotice: true })
  expect(carrier).toMatchObject({ id: 'u2', isTopmost: true, isSure: false })
  // The spinner is under the notice
  carrier.settle('u2', { isAtFoot: true, endsInNotice: true, isWorking: true })
  expect(carrier).toMatchObject({ id: 'Spinner', isSure: true })
})

test('a row that grows below leaves the buttons on the row at the top, a jump does not', () => {
  const carrier = new Carrier()
  carrier.report('tool', TOP_CUT)
  carrier.report('a1', { first: 0, last: 1, of: 2 })
  carrier.settle('a1', { isAtFoot: true })
  expect(carrier.id).toBe('tool')
  carrier.report('a1', { first: 0, last: 2, of: 3 })
  carrier.settle('a1', { isAtFoot: true })
  expect(carrier.id).toBe('tool')

  carrier.leave()
  carrier.report('a1', { first: 0, last: 3, of: 4 })
  carrier.settle('a1', { isAtFoot: true })
  expect(carrier.id).toBe('a1')
})

test('a row that grows above the screen leaves the buttons on the last row', () => {
  const carrier = new Carrier()
  carrier.report('a1', TOP_CUT)
  carrier.report('a2', END_CUT)
  carrier.settle('', { isAtFoot: false })
  carrier.report('a1', { first: 5, last: 10, of: 11 })
  carrier.settle('', { isAtFoot: false })
  expect(carrier.id).toBe('a2')
  carrier.report('a2', WHOLE)
  carrier.report('a1', TOP_CUT)
  carrier.settle('', { isAtFoot: false })
  expect(carrier.id).toBe('a1')
})

test('a jump there and back finds the row at the edge again', () => {
  const carrier = new Carrier()
  for (const [top, end] of [['u1', 'a1'], ['u2', 'a2'], ['u1', 'a1']] as const) {
    carrier.report(top, WHOLE)
    carrier.report(end, END_CUT)
    carrier.settle(top, { isAtFoot: false })
    expect(carrier.id).toBe(end)
  }
})

test('the foot of the chat has no row cut below, whatever the last report said', () => {
  const carrier = new Carrier()
  carrier.report('a1', END_CUT)
  carrier.settle('', { isAtFoot: false })
  expect(carrier).toMatchObject({ id: 'a1', isTopmost: false, isSure: true })
  // The band's word of the foot can come after the rows'
  carrier.settle('', { isAtFoot: true })
  expect(carrier.id).toBe('')
  carrier.settle('', { isAtFoot: false })
  expect(carrier.id).toBe('a1')
})

test('a row that leaves the screen gives the buttons up', () => {
  const carrier = new Carrier()
  carrier.report('a1', TOP_CUT)
  carrier.report('u2', WHOLE)
  carrier.settle('', { isAtFoot: false })
  expect(carrier.id).toBe('a1')
  carrier.report('a1', null)
  carrier.settle('u2', { isAtFoot: false })
  expect(carrier).toMatchObject({ id: 'u2', isSure: false })
})

test('the lowest row is the newest, but for those that come in at the top', () => {
  const carrier = new Carrier()
  const lowest = (rows: Record<string, OnScreen>, size: string) => {
    for (const [id, seen] of Object.entries(rows)) carrier.report(id, seen)
    carrier.settle('u2', { isAtFoot: true, size })
    return carrier.lowest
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
  expect(carrier.lowest).toBe('a2')
  carrier.report('a1', WHOLE)
  carrier.report('u1', END_CUT)
  carrier.report('u1', WHOLE)
  carrier.report('a2', null)
  carrier.settle('u1', { isAtFoot: false })
  expect(carrier).toMatchObject({ id: 'u1', isTopmost: true, isSure: false, lowest: 'u2' })
  carrier.report('a2', WHOLE)
  carrier.settle('u1', { isAtFoot: false })
  expect(carrier.lowest).toBe('a2')
})

test('a far jump to the foot forgets the row that was cut at the top', () => {
  const carrier = new Carrier()
  carrier.report('a1', TOP_CUT)
  carrier.settle('', { isAtFoot: false })
  carrier.report('u3', WHOLE)
  carrier.settle('u3', { isAtFoot: true })
  expect(carrier.id).toBe('u3')
})

test('with an echo on screen the lowest row carries the dots: one under the row at the top would cover them', () => {
  const carrier = new Carrier()
  carrier.report('a1', TOP_CUT)
  carrier.report('u2', WHOLE)
  carrier.settle('a1', { isAtFoot: false })
  expect(carrier).toMatchObject({ id: 'a1', isTopmost: true, isCovered: false })
  carrier.settle('a1', { isAtFoot: false, isEchoOnScreen: true })
  expect(carrier).toMatchObject({ id: 'u2', isTopmost: false, isSure: false, isCovered: true })
  carrier.settle('a1', { isAtFoot: true, isEchoOnScreen: true })
  expect(carrier).toMatchObject({ id: 'u2', isTopmost: false, isSure: true })
  carrier.report('u2', END_CUT)
  carrier.settle('a1', { isAtFoot: false, isEchoOnScreen: true })
  expect(carrier).toMatchObject({ id: 'u2', isTopmost: false, isSure: true })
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
  expect(carrier).toMatchObject({ id: 'a2', lowest: 'a2' })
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

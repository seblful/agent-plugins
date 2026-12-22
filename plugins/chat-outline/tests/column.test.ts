import { expect, test } from 'claude-code/testing'

import { columnOf, grouped, openFrom } from '../hooks/column'
import type { Dot } from '../types'

const TWENTY = Array.from({ length: 20 }, (_, at): Dot => ({ id: `u${at}`, text: '', answer: null, reply: '', at }))

const at = (first: number) => ({ first, last: first })

test('a long column leaves two rows free at both ends, and groups what does not fit', () => {
  const drawn = (current: number, height: number) => {
    const from = openFrom(TWENTY, at(current), height, 0)
    const { marks, offset } = columnOf(TWENTY, at(current), { height, from })
    return { glyphs: marks.map(mark => mark.glyph).join(''), offset }
  }
  expect(drawn(0, 24)).toEqual({ glyphs: `●${'○'.repeat(19)}`, offset: 2 })
  expect(drawn(0, 14)).toEqual({ glyphs: '●○○○○⋮⋮⋮⋮⋮', offset: 2 })
  expect(drawn(10, 14)).toEqual({ glyphs: '⋮⋮⋮○○●○○⋮⋮', offset: 2 })
  expect(drawn(19, 14)).toEqual({ glyphs: '⋮⋮⋮⋮⋮○○○○●', offset: 2 })
})

test('groups hold every other dot once, in order, on each side of the screen that has any', () => {
  for (let rows = 4; rows <= 20; rows += 1) {
    for (let from = 0; from <= TWENTY.length - Math.ceil(rows / 2); from += 1) {
      const groups = grouped(TWENTY, rows, from)
      expect(groups).toHaveLength(rows)
      expect(groups.every(group => group.length > 0)).toBe(true)
      expect(groups.flat()).toEqual(TWENTY)
      if (rows < TWENTY.length) expect(groups.find(group => group[0]?.at === from)).toHaveLength(1)
    }
  }
})

test('a column with no room for groups shows the dots around the screen', () => {
  const shown = (rows: number, from: number) => grouped(TWENTY, rows, from).map(group => group.map(dot => dot.at))
  expect(shown(3, 8)).toEqual([[8], [9], [10]])
  expect(shown(0, 8)).toEqual([])
  expect(shown(-3, 8)).toEqual([])
})

test('the single dots stay for a second click while the screen is among them', () => {
  const height = 14 // ten rows, five of them for single dots
  const from = (current: number, before: number) => openFrom(TWENTY, at(current), height, before)
  expect(from(10, 0)).toBe(8)
  expect([8, 10, 12].map(current => from(current, 8))).toEqual([8, 8, 8])
  expect(from(7, 8)).toBe(5)
  expect(from(13, 8)).toBe(11)
  expect(from(0, 8)).toBe(0)
  expect(from(19, 8)).toBe(15)
  expect(openFrom(TWENTY.slice(0, 3), at(0), height, 8)).toBe(0) // after a clear
})

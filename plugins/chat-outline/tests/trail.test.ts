import { expect, test } from 'claude-code/testing'

import { Trail } from '../hooks/trail'
import type { Dot } from '../types'
import { CHAT, COMPACTED, echo, END_CUT, historyOf, idsOf, LISTED, row, TOP_CUT, WHOLE } from './fixtures'

test('dots from before a compaction and of prompts sent mid-turn come from the transcript', () => {
  const trail = new Trail()
  trail.load(LISTED)
  expect(idsOf(trail.dots.map(({ id }) => ({ uuid: id })))).toEqual(['u3'])
  trail.recall(historyOf(COMPACTED))
  expect(trail.dots.map(({ id, reply }) => [id, reply])).toEqual([['u1', 'reply one'], ['u2', 'reply two'], ['u3', ''], ['late', 'reply three']])
  // They stay as the chat goes on, until it is another
  trail.load([...LISTED, row('u4', 'user', 'fourth prompt')])
  expect(trail.dots).toHaveLength(5)
  trail.clear()
  trail.load(LISTED)
  expect(trail.dots).toHaveLength(1)
})

test('the way to an old prompt starts at the closest row Claude Code finds, and goes on over those drawn', () => {
  const trail = new Trail()
  trail.load(LISTED)
  trail.recall(historyOf(COMPACTED))
  expect(trail.startsTo('u1')).toEqual(['sum', 'u3', 'a3'])
  trail.report('u2', WHOLE)
  expect(trail.startsTo('u1')).toEqual(['u2', 'sum', 'u3', 'a3'])
  expect(trail.isAbove('u1', 'sum')).toBe(true)
  expect(trail.isAbove('sum', 'u1')).toBe(false)
  const drawn = new Set(['a1', 'u2', 'sum', 'a3'])
  expect(trail.ahead(drawn, 'sum', 'u1')).toEqual(['a1', 'u2'])
  expect(trail.ahead(drawn, 'a1', 'a3')).toEqual(['a3', 'sum', 'u2'])
  expect(trail.ahead(drawn, 'a1', 'u1')).toEqual([])
})

test('a click goes to the prompt, a second one to the answer, a third back', () => {
  const trail = new Trail()
  trail.load(CHAT)
  const [first, second] = trail.dots as [Dot, Dot]
  expect(trail.click(first)).toBe('u1')
  trail.arrive('u1')
  expect(trail.click(first)).toBe('a1')
  expect(trail.click(first)).toBe('u1')
  expect(trail.click(second)).toBe('u2')
  // Scrolled away from it since
  trail.report('u2', null)
  expect(trail.click(second)).toBe('u2')
  trail.arrive('u2')
  trail.clear()
  trail.arrive('u2')
  expect(trail.click(second)).toBe('u2')
})

test('a new conversation starts with nothing on screen', () => {
  const trail = new Trail()
  trail.load(CHAT)
  trail.report('a2', TOP_CUT)
  expect(trail.settle()).toEqual({ first: 1, last: 1 })
  trail.clear()
  expect(trail.settle()).toBeNull()
})

test('a prompt the message list has caught up with has one dot', () => {
  const trail = new Trail()
  trail.load(CHAT.slice(0, 4))
  trail.place('u3', 'third prompt', '')
  trail.load(CHAT)
  expect(trail.dots.map(dot => dot.id)).toEqual(['u1', 'u2', 'u3'])
})

test('rows a far jump left at the other end are not lit with the new ones', () => {
  const trail = new Trail()
  trail.load(CHAT)
  trail.report('u1', WHOLE)
  trail.report('a1', END_CUT)
  trail.report('u3', WHOLE)
  trail.report('a3', WHOLE)
  expect(trail.settle()).toEqual({ first: 2, last: 2 })
})

test('what is lit ends at a row off the screen', () => {
  const trail = new Trail()
  trail.load(CHAT)
  trail.report('u1', WHOLE)
  trail.report('a2', null)
  trail.report('u3', WHOLE)
  expect(trail.settle()).toEqual({ first: 2, last: 2 })
})

test('what is lit ends at the row the screen cuts', () => {
  const trail = new Trail()
  trail.load(CHAT)
  trail.arrive('u3') // a skill command: it never reports itself, nor that it left
  trail.report('u1', WHOLE)
  trail.report('a1', END_CUT)
  expect(trail.settle()).toEqual({ first: 0, last: 0 })
})

test('a prompt sent mid-turn waits for the message after it to be read', () => {
  const trail = new Trail()
  trail.load(CHAT.slice(0, 4))
  expect(trail.place('late', 'and this', 'a3')).toBe(false)
  expect(trail.place('late', 'and this', '')).toBe(true)
  trail.load(CHAT)
  expect(trail.dots.map(dot => dot.id)).toEqual(['u1', 'u2', 'late', 'u3'])
})

test('a long prompt is found by its end', () => {
  const trail = new Trail()
  trail.load([row('u1', 'user', `${'word '.repeat(100)}needle`), row('u2', 'user', 'short')])
  expect(trail.matching('Needle').map(dot => dot.id)).toEqual(['u1'])
})

test("a dot's answer is the last text under its prompt, not the text before a tool call", () => {
  const trail = new Trail()
  trail.load([
    row('u1', 'user', 'read it'),
    row('a1', 'assistant', 'starting'),
    row('t1', 'user', '', { toolResults: [{ tool_use_id: 't', text: 'ok', isError: false, result: 'ok' }] }),
    row('a2', 'assistant', 'done'),
    row('a3', 'assistant', ''),
    row('u2', 'user', 'not answered yet'),
  ])
  expect(trail.dots.map(dot => dot.answer)).toEqual(['a2', null])
})

test('stepping up stops at the prompt of the exchange on screen first', () => {
  const trail = new Trail()
  trail.load(CHAT)
  const up = () => trail.nearest(trail.dots, 'up')?.id
  trail.report('u3', null)
  trail.report('a3', TOP_CUT)
  expect(up()).toBe('u3')
  trail.report('u3', WHOLE)
  trail.report('a3', WHOLE)
  trail.report('a2', null)
  expect(up()).toBe('u2')
  expect(trail.nearest(trail.dots, 'down')).toBeUndefined()
  trail.report('u1', WHOLE)
  expect(trail.nearest(trail.dots, 'down')?.id).toBe('u2')
})

test('a skill command, whose row never reports, does not hold the steps up', () => {
  const trail = new Trail()
  trail.load(CHAT)
  const up = () => trail.nearest(trail.dots, 'up')?.id
  trail.report('a1', null)
  trail.report('a2', TOP_CUT)
  expect(up()).toBe('u2')
  trail.report('a2', WHOLE)
  trail.arrive('u2')
  expect(up()).toBe('u1')
  // Scrolled down again, away from it
  trail.report('a2', TOP_CUT)
  expect(up()).toBe('u2')
})

test('an echo of a command counts as on screen where the rows that report leave room for it', () => {
  const trail = new Trail()
  const result = row('t2', 'user', '', { toolResults: [{ tool_use_id: 't', text: 'ok', isError: false, result: 'ok' }] })
  trail.load([...CHAT.slice(0, 2), echo('c1'), ...CHAT.slice(2, 4), result, echo('c2'), ...CHAT.slice(4)])
  expect(trail.isEchoOnScreen()).toBe(true) // no message is on screen: nothing tells

  trail.report('a1', END_CUT)
  expect(trail.isEchoOnScreen()).toBe(false)
  trail.report('a1', TOP_CUT)
  expect(trail.isEchoOnScreen()).toBe(true)
  trail.report('u2', WHOLE)
  expect(trail.isEchoOnScreen()).toBe(true)

  trail.report('a1', null)
  trail.report('u2', TOP_CUT)
  trail.report('a2', END_CUT)
  expect(trail.isEchoOnScreen()).toBe(false)
  trail.report('a2', WHOLE) // a tool's row stands between the two
  expect(trail.isEchoOnScreen()).toBe(true)
})

test('skill commands and shell lines have an echo too', () => {
  for (const text of ['<bash-input>ls</bash-input>', '<command-message>init</command-message>\n<command-name>/init</command-name>']) {
    const trail = new Trail()
    trail.load([...CHAT.slice(0, 2), row('c1', 'user', text), ...CHAT.slice(2)])
    trail.report('u2', WHOLE)
    expect(trail.isEchoOnScreen()).toBe(true)
    trail.report('u2', TOP_CUT)
    expect(trail.isEchoOnScreen()).toBe(false)
  }
})

import { expect, test } from 'claude-code/testing'

import { Jumper } from '../hooks/jump'
import type { Scroller } from '../hooks/jump'
import { Trail } from '../hooks/trail'

const IDS = ['u1', 'a1', 'u2', 'a2', 'u3', 'a3']

type Chat = {
  found: string[] // the rows a scroll finds at first
  opens?: Record<string, string[]> // those it finds once at this one
}

/** A chat whose rows were all drawn once, and the list of those scrolled to; `during` runs within each scroll. */
function chatOf({ found, opens = {} }: Chat, during: (rowId: string) => Promise<unknown> | void = () => {}) {
  const trail = new Trail()
  trail.load(IDS.map(uuid => ({ uuid, role: uuid.startsWith('u') ? 'user' : 'assistant', text: uuid })))
  const jumper = new Jumper(trail, () => {})
  for (const id of IDS) jumper.note(id)
  const known = new Set(found)
  const asked: string[] = []
  const reached: string[] = []
  const by: Scroller = {
    scroll: async ({ to }) => {
      const id = typeof to === 'object' && 'requestId' in to ? to.requestId : ''
      asked.push(id)
      await during(id)
      if (!known.has(id)) return { deny: 'no such row' }
      reached.push(id)
      for (const row of opens[id] ?? []) known.add(row)
      return {}
    },
    sleep: async () => {},
  }
  return { by, jumper, asked, reached }
}

test('a row Claude Code finds is gone to at once', async () => {
  const { by, jumper, asked } = chatOf({ found: ['u1'] })
  expect(await jumper.to(by, 'u1')).toBe(true)
  expect(asked).toEqual(['u1'])
})

test('a row it does not find is reached over the rows between', async () => {
  const { by, jumper, reached } = chatOf({ found: ['a3', 'u3'], opens: { u3: ['a2', 'u2'], u2: ['a1', 'u1'] } })
  expect(await jumper.to(by, 'u1')).toBe(true)
  expect(reached).toEqual(['u3', 'u2', 'u1'])
})

test('a jump that gets no further gives up', async () => {
  const { by, jumper, reached } = chatOf({ found: ['u3', 'a3'] })
  expect(await jumper.to(by, 'u1')).toBe(false)
  expect(new Set(reached)).toEqual(new Set(['u3']))
  const none = chatOf({ found: [] })
  expect(await none.jumper.to(none.by, 'u1')).toBe(false)
  expect(none.reached).toEqual([])
})

test('a second jump takes over from one whose first scroll is not answered yet', async () => {
  let second: Promise<boolean> | undefined
  const { by, jumper, reached } = chatOf({ found: ['a2', 'u3', 'a3'] }, () => {
    second ??= Promise.resolve().then(() => jumper.to(by, 'u3'))
    return Promise.resolve().then(() => {})
  })
  expect(await jumper.to(by, 'u1')).toBe(true) // so nothing says that it failed
  expect(await second).toBe(true)
  expect(reached).toEqual(['u3'])
})

test('a second jump takes over from one among the rows between', async () => {
  let second: Promise<boolean> | undefined
  const { by, jumper, reached } = chatOf({ found: ['u3', 'a3'] }, async rowId => {
    // The way to u1 has begun: this row is not found, and the next ones are not to be tried
    if (rowId !== 'a1' || second) return
    second = jumper.to(by, 'a3')
    await second
  })
  expect(await jumper.to(by, 'u1')).toBe(true)
  expect(await second).toBe(true)
  expect(reached).toEqual(['a3'])
})

test('another conversation ends the jump under way', async () => {
  const { by, jumper, reached } = chatOf({ found: ['u3', 'a3'] }, () => jumper.cancel())
  expect(await jumper.to(by, 'u1')).toBe(true)
  expect(reached).toEqual([])
})

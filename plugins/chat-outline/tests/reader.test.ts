import type { SessionMessage } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { Reader } from '../hooks/reader'
import type { Source } from '../hooks/reader'
import { Trail } from '../hooks/trail'
import { CHAT, COMPACTED, echo, fileOf, LISTED, row, WHOLE } from './fixtures'

/** A session whose reads wait until the test answers them, in any order. */
function session() {
  const lists: ((rows: SessionMessage[]) => void)[] = []
  const files: ((text: string) => void)[] = []
  const source: Source = {
    messages: () => new Promise(resolve => lists.push(resolve)),
    transcript: async () => {
      const text = await new Promise<string>(resolve => files.push(resolve))
      return { size: text.length, read: async (offset, length) => text.slice(offset, offset + length) }
    },
  }
  const trail = new Trail()
  return { source, lists, files, trail, reader: new Reader(trail) }
}

const idsIn = (trail: Trail) => trail.dots.map(({ id }) => id)

test('an answer that comes after a later one does not count', async () => {
  const { source, lists, trail, reader } = session()
  reader.note('u2')
  const first = reader.refresh(source)
  reader.note('u3')
  const second = reader.refresh(source)
  lists[1]?.(CHAT)
  await second
  const { revision } = reader
  lists[0]?.(CHAT.slice(0, 4))
  expect(await first).toBe(false)
  expect(idsIn(trail)).toEqual(['u1', 'u2', 'u3'])
  expect(reader.revision).toBe(revision)
})

test('an answer counts while a later one is still awaited', async () => {
  const { source, lists, trail, reader } = session()
  reader.note('u2')
  const first = reader.refresh(source)
  reader.note('u3')
  void reader.refresh(source)
  lists[0]?.(CHAT.slice(0, 4))
  await first
  expect(idsIn(trail)).toEqual(['u1', 'u2'])
})

test('an answer from before another conversation does not count, and the list is read again', async () => {
  const { source, lists, trail, reader } = session()
  reader.note('u1')
  const before = reader.refresh(source)
  reader.restart()
  lists[0]?.(CHAT)
  expect(await before).toBe(false)
  expect(idsIn(trail)).toEqual([])
  const after = reader.refresh(source)
  lists[1]?.([row('u7', 'user', 'one')])
  expect(await after).toBe(true)
  expect(idsIn(trail)).toEqual(['u7'])
})

test('a transcript read before a rewind does not count, though the chat starts with the same message', async () => {
  const { source, lists, files, trail, reader } = session()
  const read = async (at: number) => {
    const refresh = reader.refresh(source)
    lists[at]?.(LISTED)
    return refresh
  }
  reader.note('u3')
  expect(await read(0)).toBe(true)
  const before = reader.recall(source)
  reader.restart()
  expect(await read(1)).toBe(true)
  files[0]?.(fileOf(COMPACTED))
  expect(await before).toBe(false)
  expect(idsIn(trail)).toEqual(['u3'])
  const after = reader.recall(source)
  files[1]?.(fileOf(COMPACTED))
  expect(await after).toBe(true)
  expect(idsIn(trail)).toEqual(['u1', 'u2', 'u3', 'late'])
})

test('a prompt placed late changes the trail once more: its dots may have been saved during the wait', async () => {
  const { source, lists, trail, reader } = session()
  reader.note('late', 'sent mid-turn')
  const refresh = reader.refresh(source)
  lists[0]?.(CHAT)
  while (lists.length < 2) await Promise.resolve() // it asks what follows the prompt
  const { revision } = reader
  expect(idsIn(trail)).toEqual(['u1', 'u2', 'u3'])
  lists[1]?.(CHAT.slice(4))
  await refresh
  expect(idsIn(trail)).toEqual(['u1', 'u2', 'late', 'u3'])
  expect(reader.revision).toBeGreaterThan(revision)
})

test("a command's echo, which no row tells of, has the list read again", async () => {
  const { source, lists, trail, reader } = session()
  reader.note('u1')
  const first = reader.refresh(source)
  lists[0]?.(CHAT)
  await first
  trail.report('a3', WHOLE)
  expect(trail.isEchoOnScreen()).toBe(false)
  reader.grow()
  const second = reader.refresh(source)
  lists[1]?.([...CHAT, echo('c1')])
  await second
  expect(trail.isEchoOnScreen()).toBe(true)
})

test('nothing is read until a message is missing', async () => {
  const { source, lists, reader } = session()
  expect(await reader.refresh(source)).toBe(false)
  expect(lists).toHaveLength(0)
})

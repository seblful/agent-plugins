import { expect, test } from 'claude-code/testing'

import { CHAT, COMPACTED, historyOf, idsOf, line, LISTED, row } from './fixtures'

test('the transcript is followed across a compaction, wherever its pieces are cut', () => {
  const ids = ['u1', 'a1', 'u2', 'a2', 'sum', 'u3', 'late', 'a3']
  for (const size of [1, 7, 100, Infinity]) expect(idsOf(historyOf(COMPACTED, size).chat(LISTED))).toEqual(ids)
  const [, reply] = historyOf(COMPACTED).chat(LISTED)
  expect(reply).toEqual({ uuid: 'a1', role: 'assistant', text: 'reply\none' })
})

test('a compaction that names a message never written goes on from the one before it', () => {
  const side = line('assistant', 'side2', 'side', "a subagent's reply", { isSidechain: true })
  const lines = COMPACTED.flatMap(each => (each.uuid === 'cut' ? [side, { ...each, logicalParentUuid: 'unwritten' }] : [each]))
  expect(idsOf(historyOf(lines).chat(LISTED)).slice(0, 5)).toEqual(['u1', 'a1', 'u2', 'a2', 'sum'])
})

test('a transcript that is broken, in a circle or of another chat ends the way back', () => {
  const circle = [line('user', 'u1', 'a1', 'one'), line('assistant', 'a1', 'u1', 'two')]
  expect(idsOf(historyOf(circle).chat([row('a1', 'assistant', '')]))).toEqual(['u1', 'a1'])
  expect(historyOf(circle).chat(CHAT.slice(4))).toEqual([])
  const history = historyOf(circle)
  history.add('null\n{"type":"user","uu\n')
  expect(history.chat(CHAT.slice(0, 2))).toHaveLength(2)
})

test('a transcript tells whether the chat ends in a notice', () => {
  const notice = { type: 'system', subtype: 'informational', uuid: 'n1', parentUuid: 'a3' }
  // An attachment is not drawn
  expect(historyOf([...COMPACTED, notice, { type: 'attachment', uuid: 'date', parentUuid: 'n1' }]).endsInNotice).toBe(true)
  expect(historyOf([...COMPACTED, notice, line('user', 'u4', 'n1', 'on')]).endsInNotice).toBe(false)
})

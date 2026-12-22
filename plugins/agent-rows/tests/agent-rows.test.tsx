import type { AgentInfo, RenderSurface } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

const NOW = 1_765_000_000_000

const SCOUT: AgentInfo = {
  id: 'a1',
  name: 'scout',
  type: 'Explore',
  description: 'Survey the repo',
  label: 'Reading scripts/check_repo.py',
  status: 'running',
  taskStatus: 'running',
  kind: 'local_agent',
  startTime: NOW - 95_000,
  cwd: '/repo',
  model: 'claude-haiku-5-5-20261001',
  effort: 'high',
  contextWindowSize: 200_000,
  tokenCount: 120_000,
  tokenSamples: [100_000, 110_000, 120_000],
  cost: { usd: 0.42 },
  hasRow: true,
}

function row(surface: RenderSurface, agent: Partial<AgentInfo> = {}, columns?: number) {
  return {
    plugin: 'agent-rows',
    component: 'AgentRow' as const,
    requestId: SCOUT.id,
    surface,
    props: { ...SCOUT, ...agent, rowIds: [SCOUT.id], isHidden: false, ...(columns === undefined ? {} : { columns }) },
  }
}

// The row's whole line: the outer Text holds every column
const ROW = /scout/

test('the terminal row leads with what the agent is doing', async ($, on) => {
  mock.clock(on, { now: NOW })
  const ui = await $.ui.mount(row('terminal'))
  expect((await ui.find({ type: 'Text', text: ROW }))?.text).toBe(
    '● scout Explore │ Reading scripts/check_repo.py │ ████░░ 60% 120k │ 1m35s │ ~$0.42 │ ▁▅█ │ haiku 5.5 · high',
  )
  await ui.unmount()
})

test('a narrow terminal row drops stats right to left and cuts the label', async ($, on) => {
  mock.clock(on, { now: NOW })
  const at80 = await $.ui.mount(row('terminal', {}, 80))
  expect((await at80.find({ type: 'Text', text: ROW }))?.text).toBe(
    '● scout Explore │ Reading scripts/chec… │ ████░░ 60% 120k │ 1m35s │ ~$0.42 │ ▁▅█',
  )
  await at80.unmount()

  const at60 = await $.ui.mount(row('terminal', {}, 60))
  expect((await at60.find({ type: 'Text', text: ROW }))?.text).toBe(
    '● scout Explore │ Reading scripts… │ ████░░ 60% 120k │ 1m35s',
  )
  await at60.unmount()
})

test('a short label is padded so the stats line up at the right edge', async ($, on) => {
  mock.clock(on, { now: NOW })
  const ui = await $.ui.mount(row('terminal', { label: 'Survey the repo' }, 80))
  const text = (await ui.find({ type: 'Text', text: ROW }))?.text
  expect(text).toBe(`● scout Explore │ ${'Survey the repo'.padEnd(21)} │ ████░░ 60% 120k │ 1m35s │ ~$0.42 │ ▁▅█`)
  expect([...(text ?? '')].length).toBe(80)
  await ui.unmount()
})

test('a wide label is measured in cells, so the stats still end at the right edge', async ($, on) => {
  mock.clock(on, { now: NOW })
  const stats = '████░░ 60% 120k │ 1m35s │ ~$0.42 │ ▁▅█'
  // 21 cells for the label: ten wide characters and the ellipsis
  const cjk = await $.ui.mount(row('terminal', { label: '日本語のラベルを読む中です' }, 80))
  expect((await cjk.find({ type: 'Text', text: ROW }))?.text).toBe(`● scout Explore │ 日本語のラベルを読む… │ ${stats}`)
  await cjk.unmount()

  // A joined emoji is one two-cell glyph
  for (const emoji of ['🚀', '👩‍💻', '⚠️']) {
    const ui = await $.ui.mount(row('terminal', { label: `${emoji} Ship it` }, 80))
    expect((await ui.find({ type: 'Text', text: ROW }))?.text).toBe(
      `● scout Explore │ ${emoji} Ship it${' '.repeat(11)} │ ${stats}`,
    )
    await ui.unmount()
  }
})

test('a model id with a date and no minor version keeps the date out', async ($, on) => {
  mock.clock(on, { now: NOW })
  const ui = await $.ui.mount(row('terminal', { model: 'claude-sonnet-4-20250514' }))
  expect((await ui.find({ type: 'Text', text: ROW }))?.text).toContain('│ sonnet 4 · high')
  await ui.unmount()
})

test('a finished agent shows no clock or token line', async ($, on) => {
  mock.clock(on, { now: NOW })
  const ui = await $.ui.mount(row('terminal', { status: 'completed', taskStatus: 'completed' }))
  expect((await ui.find({ type: 'Text', text: ROW }))?.text).toBe(
    '✓ scout Explore │ Reading scripts/check_repo.py │ ████░░ 60% 120k │ ~$0.42 │ haiku 5.5 · high',
  )
  await ui.unmount()
})

test('a held agent says it is waiting in place of its clock', async ($, on) => {
  mock.clock(on, { now: NOW })
  const ui = await $.ui.mount(row('terminal', { status: 'waiting' }))
  expect((await ui.find({ type: 'Text', text: ROW }))?.text).toBe(
    '● scout Explore │ waiting │ Reading scripts/check_repo.py │ ████░░ 60% 120k │ ~$0.42 │ haiku 5.5 · high',
  )
  await ui.unmount()
})

test('an unnamed agent goes by its type, its description stands in for a label, and a cent rounds away', async ($, on) => {
  mock.clock(on, { now: NOW })
  const { name: _, ...unnamed } = SCOUT
  const ui = await $.ui.mount({
    ...row('terminal'),
    props: { ...unnamed, label: '', status: 'killed', cost: { usd: 0.004 }, rowIds: [SCOUT.id], isHidden: false },
  })
  expect((await ui.find({ type: 'Text', text: /Explore/ }))?.text).toBe(
    '⊘ Explore │ Survey the repo │ ████░░ 60% 120k │ haiku 5.5 · high',
  )
  await ui.unmount()
})

test('a cost Claude Code could not price is marked', async ($, on) => {
  mock.clock(on, { now: NOW })
  const ui = await $.ui.mount(row('terminal', { status: 'completed', cost: { usd: 1.5, hasUnknownPrice: true } }))
  expect((await ui.find({ type: 'Text', text: ROW }))?.text).toContain('~$1.50?')
  await ui.unmount()
})

test('desktop and VS Code get one line with the label last, for the surface to cut', async ($, on) => {
  mock.clock(on, { now: NOW })
  for (const surface of ['desktop', 'vscode'] as const) {
    const ui = await $.ui.mount(row(surface, {}, 60))
    expect((await ui.find({ type: 'Text', text: ROW }))?.text).toBe(
      '● scout Explore │ 60% 120k │ 1m35s │ ~$0.42 │ Reading scripts/check_repo.py',
    )
    await ui.unmount()
  }
})

test('a phone gets the stats alone, under the row it draws itself', async ($, on) => {
  mock.clock(on, { now: NOW })
  const ui = await $.ui.mount(row('mobile'))
  expect((await ui.find({ type: 'Text', text: /60%/ }))?.text).toBe(
    '████░░ 60% 120k │ 1m35s │ ~$0.42 │ ▁▅█ │ haiku 5.5 · high',
  )
  await ui.unmount()
})

test('rows are redrawn while an agent runs, and not once none does', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  let agents: AgentInfo[] = [SCOUT]
  let redraws = 0
  on('agent.list', () => ({ value: agents }))
  on('ui.invalidate', () => {
    redraws += 1
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  await clock.advance(5000)
  expect(redraws).toBe(1)

  agents = [{ ...SCOUT, status: 'completed', taskStatus: 'completed' }]
  await clock.advance(5000)
  expect(redraws).toBe(1)
})

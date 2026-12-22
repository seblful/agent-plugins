import type { AgentInfo, Color, RenderSurface } from 'claude-code'

/** A run of text in one style; a segment is the runs of one column. */
export type Run = { text: string; color?: Color; dim?: boolean; bold?: boolean }
type Segment = readonly Run[]
/** A segment and its drop rank: the highest rank goes first when space runs out. */
type Ranked = readonly [Segment, number]

/**
 * What a surface draws: `row`, the terminal's full row fitted to its columns;
 * `line`, one line the surface cuts at its end (desktop, VS Code), so the long
 * label goes last; `stats`, the numbers alone, under the row a phone app
 * already draws with the agent's name and label.
 */
export type Layout = 'row' | 'line' | 'stats'

export const layoutFor = (surface: RenderSurface): Layout =>
  surface === 'terminal' ? 'row' : surface === 'mobile' ? 'stats' : 'line'

const SEP: Run = { text: ' │ ', dim: true }
const SEP_WIDTH = 3
const LABEL_MIN = 16 // narrower than this and the label is not worth showing
const BAR_WIDTH = 6
const TICKS = '▁▂▃▄▅▆▇█'

const STATUS: Partial<Record<AgentInfo['status'], Run>> = {
  running: { text: '●', color: 'cyan' },
  waiting: { text: '●', color: 'warning' },
  idle: { text: '○', dim: true },
  completed: { text: '✓', color: 'success' },
  failed: { text: '✗', color: 'error' },
  killed: { text: '⊘', dim: true },
}

const EFFORT: Partial<Record<string, Omit<Run, 'text'>>> = {
  low: { dim: true },
  medium: { color: 'blue' },
  high: { color: 'green' },
  xhigh: { color: 'yellow' },
  max: { color: 'magenta' },
}

const JOINER = '\u{200d}'
const EMOJI_STYLE = '\u{fe0f}' // draws the character before it as a two-cell emoji
const ZERO_WIDTH = /^[\p{Mn}\p{Me}\p{Cf}\p{Emoji_Modifier}]$/u
const FLAG_HALF = /^\p{Regional_Indicator}$/u // two of them make one two-cell flag
const WIDE =
  /^[\p{Emoji_Presentation}\u{1100}-\u{115f}\u{2e80}-\u{303e}\u{3041}-\u{a4cf}\u{ac00}-\u{d7a3}\u{f900}-\u{faff}\u{fe30}-\u{fe6f}\u{ff01}-\u{ff60}\u{ffe0}-\u{ffe6}\u{20000}-\u{3fffd}]$/u

// Terminal cells, not characters: CJK and emoji take two, and a joined emoji
// takes the two of its first part
function cells(text: string): number {
  let total = 0
  let last = 0
  let joined = false
  for (const ch of text) {
    if (ch === EMOJI_STYLE && last === 1) {
      total += 1
      last = 2
    } else if (!joined && !ZERO_WIDTH.test(ch)) {
      last = !FLAG_HALF.test(ch) && WIDE.test(ch) ? 2 : 1
      total += last
    }
    joined = ch === JOINER
  }
  return total
}
const width = (runs: readonly Run[]): number => runs.reduce((n, run) => n + cells(run.text), 0)
const join = (segments: readonly Segment[]): Run[] =>
  segments.filter(s => s.length > 0).flatMap((s, i) => (i ? [SEP, ...s] : [...s]))

const severity = (pct: number): Color => (pct >= 80 ? 'error' : pct >= 50 ? 'warning' : 'success')

export function tokens(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`
  return `${n}`
}

export function elapsed(ms: number): string {
  const secs = Math.floor(ms / 1000)
  if (secs < 60) return `${secs}s`
  const mins = Math.floor(secs / 60)
  if (mins < 60) return `${mins}m${String(secs % 60).padStart(2, '0')}s`
  return `${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, '0')}m`
}

// "claude-haiku-5-5-20261001" → "haiku 5.5", "claude-sonnet-4-20250514" →
// "sonnet 4"; anything else passes through
export function shortModel(id: string): string {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(id)
  return m ? `${m[1]} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : id
}

function truncate(text: string, room: number): string {
  if (cells(text) <= room) return text
  let kept = ''
  for (const ch of text) {
    if (cells(kept + ch) > room - 1) break
    kept += ch
  }
  return `${kept}…`
}

const labelOf = (agent: AgentInfo): string => (agent.label || agent.description).replace(/\s+/g, ' ').trim()

function head(agent: AgentInfo): Segment {
  const runs: Run[] = [
    STATUS[agent.status] ?? { text: '·', dim: true },
    { text: ' ' },
    { text: agent.name ?? agent.type, bold: true },
  ]
  // A named agent hides its type; show it when it adds something
  if (agent.name && agent.type !== agent.name) runs.push({ text: ` ${agent.type}`, dim: true })
  return runs
}

// Held on its own background work, a plan's approval, or an agent it started
function held(agent: AgentInfo): Segment {
  return agent.status === 'waiting' ? [{ text: 'waiting', color: 'warning', bold: true }] : []
}

function context(agent: AgentInfo, withBar: boolean): Segment {
  const used = agent.tokenCount
  if (!agent.contextWindowSize) return [{ text: tokens(used), dim: true }]
  const pct = (used / agent.contextWindowSize) * 100
  const share: Run[] = [
    { text: `${Math.round(pct)}%`, color: severity(pct) },
    { text: ` ${tokens(used)}`, dim: true },
  ]
  if (!withBar) return share
  const filled = Math.round((Math.min(Math.max(pct, 0), 100) / 100) * BAR_WIDTH)
  return [
    { text: '█'.repeat(filled), color: severity(pct) },
    { text: '░'.repeat(BAR_WIDTH - filled), dim: true },
    { text: ' ' },
    ...share,
  ]
}

// Only a running agent's clock means anything: the row has no end time
function clock(agent: AgentInfo, now: number): Segment {
  if (agent.status !== 'running' || !agent.startTime) return []
  return [{ text: elapsed(Math.max(now - agent.startTime, 0)), dim: true }]
}

// Claude Code's figure is an estimate, never the bill, hence the ~; a ? marks
// a model it had no price for
function cost(agent: AgentInfo): Segment {
  const usd = agent.cost?.usd ?? 0
  if (usd < 0.01) return []
  return [{ text: `~$${usd.toFixed(2)}${agent.cost?.hasUnknownPrice ? '?' : ''}`, dim: true }]
}

// Token growth over the last readings; a flat line on a running agent means
// it is waiting on a tool or stuck
function spark(agent: AgentInfo): Segment {
  const samples = agent.tokenSamples
  if (agent.status !== 'running' || samples.length < 2) return []
  const lo = Math.min(...samples)
  const span = Math.max(...samples) - lo
  const line = samples.map(n => TICKS[span ? Math.round(((n - lo) / span) * (TICKS.length - 1)) : 0]).join('')
  return [{ text: line, color: span ? 'blue' : 'warning' }]
}

function model(agent: AgentInfo): Segment {
  const parts: Run[] = []
  if (agent.model) parts.push({ text: shortModel(agent.model), color: 'cyan' })
  if (agent.effort !== undefined) {
    const text = typeof agent.effort === 'number' ? tokens(agent.effort) : agent.effort
    parts.push({ text, ...(EFFORT[text] ?? { dim: true }) })
  }
  return parts.length === 2 ? [parts[0]!, { text: ' · ', dim: true }, parts[1]!] : parts
}

// Drops the highest-ranked segment until the rest fit `budget`
function fit(segments: readonly Ranked[], budget: number): Segment[] {
  let kept = segments.filter(([s]) => s.length > 0)
  while (kept.length > 0 && width(join(kept.map(([s]) => s))) > budget) {
    const worst = kept.reduce((a, b) => (b[1] > a[1] ? b : a))
    kept = kept.filter(s => s !== worst)
  }
  return kept.map(([s]) => s)
}

// The terminal: name, label, then the stats, which drop right to left until the
// start of the label fits; the label takes what is left
function row(agent: AgentInfo, columns: number | undefined, now: number): Run[] {
  const lead = [head(agent), held(agent)]
  const label = labelOf(agent)
  const stats: Ranked[] = [
    [context(agent, true), 1],
    [clock(agent, now), 2],
    [cost(agent), 3],
    [spark(agent), 4],
    [model(agent), 5],
  ]
  if (!columns) return join([...lead, label ? [{ text: label }] : [], ...stats.map(([s]) => s)])

  const leadWidth = width(join(lead))
  const labelMin = Math.min(cells(label), LABEL_MIN)
  if (label) {
    const kept = fit(stats, columns - leadWidth - SEP_WIDTH - labelMin - SEP_WIDTH)
    const statsWidth = kept.length > 0 ? SEP_WIDTH + width(join(kept)) : 0
    const room = columns - leadWidth - SEP_WIDTH - statsWidth
    if (room >= labelMin) {
      // Padded, so every row's stats end at the right edge, lined up
      const text = truncate(label, room)
      const padded = kept.length > 0 ? text + ' '.repeat(room - cells(text)) : text
      return join([...lead, [{ text: padded }], ...kept])
    }
  }
  return join([...lead, ...fit(stats, columns - leadWidth - SEP_WIDTH)])
}

/**
 * One agent's row in the layout its surface takes (`layoutFor`).
 *
 * `columns` fits a `row`: without it, everything is kept; the other layouts are
 * cut by their surface.
 */
export function agentRow(
  agent: AgentInfo,
  { layout, columns, now }: { layout: Layout; columns?: number; now: number },
): Run[] {
  const label = labelOf(agent)
  const runs =
    layout === 'row'
      ? row(agent, columns, now)
      : layout === 'line'
        ? join([head(agent), held(agent), context(agent, false), clock(agent, now), cost(agent), label ? [{ text: label }] : []])
        : join([held(agent), context(agent, true), clock(agent, now), cost(agent), spark(agent), model(agent)])
  return runs.filter(run => run.text)
}

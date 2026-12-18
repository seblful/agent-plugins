import type { Register, TextProps } from 'claude-code'

import { agentRow, layoutFor } from './row'

const REFRESH_MS = 5000
const NESTED_INDENT = 2 // a nested row's connector takes two columns

export const register: Register = on => {
  // Claude Code redraws a row when its tokens move; a running agent waiting on
  // a tool needs a nudge, or its clock stops
  on('session.start', ($, e, next) => {
    $.clock.every(REFRESH_MS, async () => {
      const agents = await $.agent.list()
      if (agents.some(agent => agent.hasRow && agent.status === 'running')) $.ui.invalidate('ui.render')
    })
    return next(e)
  })

  on('ui.render', { component: 'AgentRow' }, async ($, e, next) => {
    const agent = e.props
    // A row the person's settings hide stays hidden
    if (agent.isHidden) return next(e)

    const columns = agent.columns === undefined ? undefined : agent.columns - (agent.parentId ? NESTED_INDENT : 0)
    const runs = agentRow(agent, { layout: layoutFor(e.surface), columns, now: await $.clock.now() })
    const { Text } = $.ui.resolve(e)

    return (
      <Text wrap="truncate-end">
        {runs.map(run => {
          const style: TextProps = {}
          if (run.color) style.color = run.color
          if (run.dim) style.dimColor = true
          if (run.bold) style.weight = 'bold'
          return <Text {...style}>{run.text}</Text>
        })}
      </Text>
    )
  })
}

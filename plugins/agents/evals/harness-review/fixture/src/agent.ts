import { instructions } from './instructions.js'
import type { Tool, ToolArgs } from './tools.js'

export type Message = { role: 'system' | 'user' | 'assistant' | 'tool'; content: string }
export type Reply = { text: string; call?: { name: string; args: ToolArgs } }
export type Model = (messages: Message[]) => Promise<Reply>

const TOOL_TIMEOUT_MS = 2_000
const ATTEMPTS = 3

async function withTimeout<T>(work: Promise<T>): Promise<T> {
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('timeout')), TOOL_TIMEOUT_MS),
  )
  return Promise.race([work, timeout])
}

async function runTool(tool: Tool, args: ToolArgs): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await withTimeout(tool(args))
    } catch (error) {
      if (attempt === ATTEMPTS) return `Error: ${String(error)}`
    }
  }
}

/** Answers one patient message, calling tools until the model replies with text alone. */
export async function answer(
  model: Model,
  tools: Record<string, Tool>,
  history: Message[],
  input: string,
): Promise<string> {
  history.push({ role: 'user', content: input })
  while (true) {
    const reply = await model([{ role: 'system', content: instructions }, ...history])
    history.push({ role: 'assistant', content: reply.text })
    if (!reply.call) return reply.text
    const tool = tools[reply.call.name]
    const result = tool ? await runTool(tool, reply.call.args) : 'Error: no such tool'
    history.push({ role: 'tool', content: result })
  }
}

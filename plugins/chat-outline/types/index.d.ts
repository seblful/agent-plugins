// `at` is its place among all the prompts; `answer` the last text Claude wrote under it
export type Dot = { id: string; text: string; answer: string | null; at: number }

// The first and last exchange with a row on screen, by their `at`
export type Span = { first: number; last: number }

declare module 'claude-code' {
  interface PluginState {
    'chat-outline': { dots: Shaped<Dot[]>; onScreen: Shaped<Span | null>; search: Shaped<string> }
  }
}

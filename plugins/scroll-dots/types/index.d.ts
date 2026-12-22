export type Dot = { id: string; text: string }

// Indexes into the dots: the first and last exchange with a row on screen
export type Span = { first: number; last: number }

declare module 'claude-code' {
  interface PluginState {
    'scroll-dots': { dots: Shaped<Dot[]>; onScreen: Shaped<Span | null> }
  }
}

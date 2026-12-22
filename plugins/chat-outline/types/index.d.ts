// `at` is its place among all the prompts; `answer` is the last message Claude wrote
// under it, and `reply` how that message starts
export type Dot = { id: string; text: string; answer: string | null; reply: string; at: number }

// The first and last exchange with a row on screen, by their `at`
export type Span = { first: number; last: number }

// The chat row that holds the dots' buttons, and what tells where on the screen it stands
export type Rail = {
  id: string
  isTopmost: boolean // it stands at the chat's first row; else at its last
  isUnderlaid: boolean // the underlay draws the dots at rest; else the row does, as its place is a guess or a fill may cover them
  height: number // the chat's, in rows
  from: number // the first dot with a row of its own, where they do not all fit
  pinned: number // rows of it that the pinned prompt takes
  columns: number // the window's
  cards: string // the row that holds the dots' cards: those under it would be painted over them
}

declare module 'claude-code' {
  interface PluginState {
    'chat-outline': {
      dots: Shaped<Dot[]>
      onScreen: Shaped<Span | null>
      rail: Shaped<Rail | null>
      isHidden: Shaped<boolean>
    }
  }
}

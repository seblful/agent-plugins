// `at` is its place among all the prompts; `answer` is the last message Claude wrote
// under it, and `reply` how that message starts
export type Dot = { id: string; text: string; answer: string | null; reply: string; at: number }

// The first and last exchange with a row on screen, by their `at`
export type Span = { first: number; last: number }

// The chat rows that hold the dots' buttons, and what tells where on the screen the dots stand
export type Rail = {
  holders: string[] // the last is the lowest, and holds the cards: rows under a card's would be painted over it
  isCovered: boolean // a fill, of a command's echo or a row clicked open, may cover the underlay's dots: the rows draw theirs at rest too
  height: number // the chat's, in rows
  from: number // the first dot with a row of its own, where they do not all fit
  columns: number // the window's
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

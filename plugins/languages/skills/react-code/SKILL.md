---
name: react-code
description: "The React layer for interfaces that will outlive a demo — how the general principles are spelled in components (where state lives, effects, server data, loading and failure, identity, focus, tests) and the traps easy to miss in it. Use when writing, changing, or reviewing React components, hooks, data fetching, forms, routes, or component tests. Not for the TypeScript around them (typescript-code), language-agnostic defects (code-smells), module shape (codebase-design), or choosing how a page should look."
---

# React Code

How the principles of `code-smells` and `codebase-design` are written in React, plus the traps particular to it. What holds in every language lives there, and what holds for all TypeScript lives in `typescript-code`; this file holds only what is React. If `code` is not available, say so rather than treating this file as the whole review.

**The project's existing choices outrank every default here** — its framework, router, data library, styling, and React version. A codebase half one stack and half another is worse than either. Propose a migration; never perform one as a side effect.

Write this way without commentary; name a rule only when asked why, or when deviating from it. In existing code, fix what you are already changing and point out the rest.

## Stack — greenfield only

| Role | Default |
| --- | --- |
| Build | Vite |
| Routing | TanStack Router — search params validated and typed |
| Server data | TanStack Query |
| Client state | `useState` and `useReducer`; context for what rarely changes; a store library only once those hurt |
| Styling | Tailwind CSS |
| Lint | the `recommended` preset of `eslint-plugin-react-hooks`, beside the TypeScript lint |
| Tests | Vitest with Testing Library and `user-event`; Playwright for what needs a real browser |

## Principles, in React

| Principle | React spelling |
| --- | --- |
| One source of truth | store the minimum and compute the rest while rendering; keep the selected id, not a copy of the item |
| State lives where it is used | the closest common parent; the URL for what should survive a reload or be shared — filters, tabs, pages, never anything private, as it stays in history and logs; the data library's cache for server data, never copied into state |
| Illegal states unrepresentable | one status union, not three booleans |
| Rendering is pure | no writes, clock, randomness, or ref reads while rendering |
| Effects are for the outside world | a subscription, a timer, a browser API — each with its cleanup. What a user did belongs in the handler; what can be computed is computed |
| Identity is explicit | `key` from the data; a changed `key` to reset a component on purpose |
| Every wait has four faces | pending, failed, empty, and loaded, each one drawn. A refresh keeps the old data on screen |
| Failures stay contained | an error boundary per region that can fail alone; handlers and timers catch their own, as no boundary sees them |
| Parse at the boundary | responses, search params, and stored values parsed once, where they enter |
| Composition over configuration | `children` and slots before another boolean prop |
| The platform first | `button`, `a`, `label`, `dialog` before a `div` with handlers; every control has a name and works from the keyboard |

## Traps

Code that reads correct and is not.

**State and identity**

- **State copied from a prop** — `useState(prop)` reads it once and ignores every later value. Use the prop; name it `initialX` when ignoring updates is the point.
- **Effect chain** — an effect sets state that triggers the next effect: extra renders, and frames that show half the change. Compute it while rendering, or do it all in the handler.
- **Index as `key`** — reorder or delete a row, and its state and focus stay with the position. Use an id from the data.
- **Component defined inside a component** — a new type on every render, so everything below it remounts and loses state and focus. Move it to the top level.
- **Stale closure** — a timer or listener keeps the values of the render that made it. List every dependency, or update from the previous state; never silence the lint rule.
- **`count && <List />`** — renders `0`. Compare: `count > 0`.

**Data**

- **The old answer wins** — a slow earlier response lands last, or a poll overwrites what was just saved. Ignore or abort in the cleanup; cancel refetches in flight before an optimistic write.
- **Incomplete query key** — one input's cached answer shown for another. Everything the request depends on is in the key.
- **Request waterfall** — a child starts fetching only once its parent has rendered, or suspending queries in one component run one after another. Start them together, in the route's loader or in parallel.
- **Lost write** — a failed save shown nowhere, or the user leaving before it lands. Show the failure, keep what they typed, and offer the retry.

**What the user sees**

- **Spinner over good data** — "fetching" treated as "no data", so each refresh blanks the page. Tell the first load from a refresh; keep the previous result until the next one arrives.
- **Flash and jump** — a pending state shown for an instant, or content that pushes the page as it lands. Delay the indicator, hold it once shown, and reserve the space.
- **Wrong first paint** — theme, language, or sign-in settled in an effect, so the wrong version shows first. Settle it before the first render.
- **Lost focus** — the focused element unmounts as a dialog closes, a row goes, or a button turns into a spinner, and a keyboard user is back at the top. Keep it mounted, or move focus on purpose.

## Tests

Tests pin what a user can see and do; a refactor that keeps that keeps them green.

- **Find things as a user does** — by role and name, then label or text; a test id last. A control no role query finds is usually an accessibility bug.
- **Act with `user-event`**, not `fireEvent`: it sends the whole interaction, and refuses to click what is hidden or disabled.
- **Wait for the result** with `findBy…`, never for time.
- **Fake the network, not your hooks.** A mocked hook hides the loading and failure paths, where the bugs are.
- **A fresh cache per test, with retries off** — else one test feeds the next, and a failure case times out.
- **Cover failed and empty**, not only loaded.
- **A simulated DOM has no layout.** Overflow, scrolling, focus order, and small screens need a real browser.

## Before calling it done

Run the project's own gate if it has one; on the default stack, the one in `typescript-code`, then a production build:

```bash
npx vite build
```

Then **look at it** — narrow and wide, by keyboard alone, on a slow network, and with the request failing. No browser at hand → say it was not looked at.

## Not a finding

- Anything the linter already reports — the gate says it.
- The project's own framework, router, store, or styling where they differ from the defaults above.
- Missing `useMemo`, `useCallback`, or `memo` without a measured slow render — least of all where React Compiler is on.
- An effect that synchronizes with something outside React and cleans up.
- Fetching in an effect, with cleanup, in a project that has no data library.
- Effects running twice in development. Strict Mode does that to expose a missing cleanup.
- An index `key` on a list that never reorders, filters, or holds state.
- A prop passed down through a level or two.

**Compute what you can, store what you must, and draw every wait and failure.**

# Seblful Coding Assistant Workflows

A curated collection of workflows for Claude Code, Codex, and OpenCode, grouped by **what they act on**: code in one language, any codebase, the conversation itself, and project work across repositories. Claude Code and Codex install it as a plugin marketplace; OpenCode uses the skill directories directly.

> **⚠️ Important:** Make sure you trust a plugin before installing, updating, or using it. Anthropic does not control what MCP servers, files, or other software are included in plugins and cannot verify that they will work as intended or that they won't change. See each plugin's source for more information.

## Structure

Six plugins, grouped by their target:

- **`/plugins/languages`** — acts on code in one language: Python and TypeScript practice, testing included, plus reproducible Jupyter notebooks — each the language layer over `code`'s language-agnostic skills
- **`/plugins/code`** — acts on any codebase, in any language: review, bug diagnosis, refactoring, architectural deepening, keeping a project in sync with the template it came from, and clearing out stale branches and worktrees
- **`/plugins/lenses`** — acts on you and the conversation: code maps, terse mode, plan grilling, and a teaching workspace
- **`/plugins/meta`** — acts across all your projects: capturing bugs and ideas to a central GitHub backlog
- **`/plugins/agent-rows`** — acts on Claude Code itself: a mod that draws each subagent's row in the agent list (Claude Code only)
- **`/plugins/scroll-dots`** — acts on Claude Code itself: a mod that puts clickable dots beside the chat, one per prompt (Claude Code only)

## Installation

### Claude Code

Add this marketplace to Claude Code:

```
/plugin marketplace add seblful/agent-plugins
```

Then install plugins individually:

```
/plugin install languages@agent-plugins
/plugin install code@agent-plugins
/plugin install lenses@agent-plugins
/plugin install meta@agent-plugins
/plugin install agent-rows@agent-plugins
/plugin install scroll-dots@agent-plugins
```

Or browse them in `/plugin > Discover`.

### Codex

Codex reads the same marketplace. Add it, then install plugins individually:

```
codex plugin marketplace add seblful/agent-plugins
codex plugin add languages@agent-plugins
codex plugin add code@agent-plugins
codex plugin add lenses@agent-plugins
codex plugin add meta@agent-plugins
```

Pull new versions with `codex plugin marketplace upgrade`. The Claude subagents in `agents/` are not loaded; the skills they point to are. The `agent-rows` and `scroll-dots` mods are Claude Code only.

### OpenCode

Every skill lives in `plugins/<plugin>/skills/<skill>/` and is a standard Agent Skill. Copy a plugin's skill directories into `.agents/skills/` in your project. Put them in `~/.agents/skills/` instead to make them available across your projects. For example, to add `code-sweep` to one project, the result should be:

```text
your-project/.agents/skills/code-sweep/SKILL.md
```

Copy whole skill directories, and copy a plugin's skills together: a workflow reads its sibling reference skill (`code-sweep` reads `code-smells`). There is no marketplace, so re-copy to update. The layout is documented in [OpenCode's skills docs](https://opencode.ai/docs/skills); if a skill does not appear, restart OpenCode and check that `SKILL.md` is directly inside a named skill directory.

Ask your assistant to use a workflow by its name, for example “use `code-sweep` on `src/`.” Skills can also be selected automatically when a request matches their descriptions. Claude Code exposes plugin skills as namespaced slash commands, such as `/code:code-sweep`. Some workflows require external tools named in their instructions, such as `gh` or Copier. `refactor-interfaces` produces a local HTML report when the host cannot publish an Artifact.

## Plugins

### languages

Each language skill is the layer over `code-smells` and `codebase-design`: how their principles are spelled in that language, the traps easy to miss in it, how to test it, and what is not a finding. The named stack is the greenfield default only — a project's own choices outrank it.

`languages` depends on `code`: Claude Code installs it automatically; with OpenCode, copy `code-smells` and `codebase-design` alongside the language skills.

- **python-code** (skill) — Python: principles mapped to types, dataclasses, pydantic, `with`, and structured async; Python-only traps; pytest practice; on the uv/ruff/ty stack.
- **typescript-code** (skill) — TypeScript: strict compiler baseline, discriminated unions, `unknown` parsed at the boundary, handled promises; TypeScript-only traps; Vitest practice.
- **python-notebooks** (skill) — Reproducible Jupyter notebooks: Restart & Run All as the contract, hidden-state discipline, uv-managed kernels, promotion of stable code to modules, jupytext pairing for version control, and restraint in figures and prose.

### code

- **code-reviewer** (skill; Claude agent) — Senior code reviewer that evaluates diffs across correctness, readability, architecture, security, and performance, with severity-labeled line-level suggestions.
- **diagnosing-bugs** (skill) — A feedback-loop-first discipline for hard bugs and performance regressions: build a tight red-capable repro, minimise it, generate falsifiable hypotheses, instrument, fix with a regression test, then clean up.

The codebase routines are split by **what they change**, each pairing a workflow skill with the reference skill that defines its vocabulary. One rule separates the first two — *would the fix change what a caller must know?* No → `code-sweep`. Yes → `refactor-interfaces`. The third changes no code at all:

|  | Reference skill | Workflow skill |
| --- | --- | --- |
| **Implementations** — inside a body, callers unaffected | `code-smells` | `code-sweep` |
| **Interfaces & seams** — the shape callers see | `codebase-design` | `refactor-interfaces` |
| **Docs** — the markdown a human reads | `writing-docs` | `docs-sweep` |

- **code-smells** (skill) — Catalog of implementation-level smells across three lenses (correctness & robustness, bad practices & idiom, duplication/dead weight/complexity), each with its fix and — equally important — the false positives to suppress.
- **code-sweep** (skill) — Codebase-wide sweep against the `code-smells` catalog, every finding verified by hand and listed as a defect list tiered by severity — security hazards first, never handed off — and evidenced by before/after code — then applied in attributable batches against a baseline verification signal, behaviour changes never mixed with pure refactors, only on your approval.
- **codebase-design** (skill) — Shared vocabulary for designing deep modules: module, interface, depth, seam, adapter, leverage, locality, plus the deepening patterns.
- **docs-sweep** (skill) — Condense every markdown doc a human reads against `writing-docs`: each doc gets one verdict — keep, tighten, split, merge, or delete — presented as a plan with lines now → expected, then applied one doc at a time on your approval, moving facts rather than losing them and fixing every link that moved.
- **refactor-interfaces** (skill) — Surface deepening opportunities and reduce shallow modules, presented as a diagram-led HTML report of up to five candidates. It looks where code changes most. Pick the ones you want — the pick is the only approval — and each is designed and implemented in a shared worktree, verified against the project's own gates, and cherry-picked onto your branch — one commit per candidate, no pause between them, never pushed.
- **writing-docs** (skill) — Five laws for short, focused docs (one reader and one question, every sentence changes what the reader does, say what the code cannot, one home per fact, what survives is true), a table of what to cut, when to split, merge, or delete a doc, how to shape what stays — and what never to cut.

Alongside the pair, one workflow changes the codebase's *baseline* rather than its code:

- **update-from-template** (skill) — Pull the latest [Copier](https://copier.readthedocs.io/) template changes into a project, in any language. Previews the template diff, takes a baseline from the project's own gates, then branches, runs `copier update`, and resolves every conflict marker and `.rej` hunk by one rule — *the project wins on content, the template wins on shape* — surfacing ambiguities rather than guessing. Also adopts a template in a project that has no answers file. Requires a way to run Copier (`uvx`, `pipx`, or a global install) and a clean git tree.

And one workflow tidies the repository itself rather than its code:

- **git-cleanup** (skill) — Clear out a repo's leftover branches and worktrees, or every repo in a folder. Inventories merged, squash-merged, PR-merged, and gone-upstream branches, plus missing, dirty, locked, and orphaned worktrees — `.claude/worktrees` folders included — and tiers each as safe, at risk, or kept, showing what an at-risk deletion would lose. Applies only the numbers you approve, in the order git requires (prune, remove worktrees, delete branches, and remote branches last and only when asked), records every deleted tip SHA so any branch can be restored, and never forces a failed step on its own.

### lenses

- **zoom-out** (skill) — Map the surrounding modules and callers when unfamiliar with an area.
- **caveman** (skill) — Ultra-compressed terse communication mode (~75% token reduction).
- **grill-me** (skill) — Stress-test a plan through relentless one-question-at-a-time interview.
- **teach** (skill) — Stateful, multi-session teaching workspace: grounds every lesson in a mission, gathers high-trust resources, and builds storage strength through beautiful interactive HTML lessons, glossaries, and learning records. Its workspace file formats live in [`references/`](plugins/lenses/skills/teach/references).

### meta

> Requires the **`gh` CLI**, authenticated (`gh auth status`), and an **`ISSUES_REPO`** env var set to an `owner/name` backlog repo. `CLAUDE_ISSUES_REPO` remains supported for existing Claude Code setups. There is no default.

- **issue** (skill) — Capture a bug, feature, enhancement, task, or idea from a session as a GitHub issue in your central backlog repo. Takes what to capture as an argument, or falls back to what the session just landed on. Classifies the item, checks for duplicates, uses only existing labels, and always drafts and confirms before filing — never files silently.

### agent-rows

> Claude Code only. Once it is installed, remove `subagentStatusLine` from your settings: the mod draws in place of that command's output, so the command would keep running for nothing.

- **agent-rows** (mod) — Draws each subagent's and teammate's row in the agent list. In the terminal: status and name, what it is doing, then a context bar, elapsed time, estimated cost (`~$0.42`; a `?` marks a model Claude Code had no price for), a token sparkline (a flat yellow line means it is waiting on a tool or stuck), model and effort. The stats drop right to left and the label is cut until the row fits, with the stats lined up at the right edge. On the desktop and in VS Code it is one line with the label last; on a phone, the stats alone under the app's own row. `waiting` marks an agent held on its own background work, a plan's approval, or an agent it started. A row your settings hide stays hidden.

### scroll-dots

> Claude Code only, in the fullscreen terminal layout (`/tui fullscreen`): elsewhere Claude Code gives a mod no transcript to scroll.

- **scroll-dots** (mod) — A column of dots beside the chat, one for each prompt and skill command you sent. Click a dot to jump to that prompt; the dots of what is on screen light up as you scroll. It opens by itself in a terminal at least 144 columns wide; `/dots` opens it at any width and hides it, and the choice is kept for the next session. A resumed session has no dots for what came before its last `/compact`.

## Plugin Structure

The plugins follow the standard Claude Code plugin layout, and every skill directory is also a portable Agent Skill. Claude agents point to skills; a skill reaches only its own directory or a sibling skill:

```
plugins/
└── plugin-name/
    ├── .claude-plugin/
    │   └── plugin.json      # Plugin metadata (required)
    ├── skills/              # Agent Skills: workflows and reference skills
    │   └── <skill-name>/
    │       ├── SKILL.md
    │       ├── references/  # Files only this skill reads (optional)
    │       └── scripts/     # Helpers this skill runs (optional)
    ├── agents/              # Claude subagents pointing at a skill (optional)
    │   └── <agent>.md
    ├── hooks/               # A Claude Code mod: hooks.json and its module (mod plugins only)
    │   ├── hooks.json
    │   └── register.tsx
    └── tests/               # The mod's *.test.ts(x), run by `claude plugin test`
```

## Contributing

Open an issue or PR if you'd like to suggest a skill, fix a bug, or improve a description.

## License

MIT — see [LICENSE](LICENSE).

## Documentation

For more information on developing Claude Code plugins, see the [official documentation](https://code.claude.com/docs/en/plugins).

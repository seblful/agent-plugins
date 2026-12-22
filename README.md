# Seblful Coding Assistant Workflows

Workflows for Claude Code, Codex, and OpenCode: Agent Skills for reviewing, debugging, and refactoring code and the LLM agents you build, plus mods for Claude Code itself. Claude Code and Codex install them as a plugin marketplace; OpenCode uses the skill directories directly.

> **⚠️ Important:** Make sure you trust a plugin before installing, updating, or using it. Anthropic does not control what MCP servers, files, or other software are included in plugins and cannot verify that they will work as intended or that they won't change. See each plugin's source for more information.

## Installation

### Claude Code

Add the marketplace, then install the plugins you want:

```
/plugin marketplace add seblful/agent-plugins
/plugin install code@agent-plugins
/plugin install languages@agent-plugins
/plugin install agents@agent-plugins
/plugin install ops@agent-plugins
/plugin install agent-rows@agent-plugins
/plugin install chat-outline@agent-plugins
```

Or browse them in `/plugin > Discover`. To update from your shell, refresh the marketplace first, then each plugin, and restart Claude Code:

```
claude plugin marketplace update agent-plugins
claude plugin update code@agent-plugins
```

### Codex

```
codex plugin marketplace add seblful/agent-plugins
codex plugin add code@agent-plugins
codex plugin add languages@agent-plugins
codex plugin add agents@agent-plugins
codex plugin add ops@agent-plugins
```

Pull new versions with `codex plugin marketplace upgrade`. Codex loads the skills, not the Claude subagents in `agents/` or the mods.

### OpenCode

Copy a plugin's skill directories into `.agents/skills/` in your project, or into `~/.agents/skills/` for every project:

```text
your-project/.agents/skills/code-sweep/SKILL.md
```

Copy whole directories, and a plugin's skills together: a workflow reads its sibling reference skill. With `languages`, also copy `code-smells` and `codebase-design` from `code`. Re-copy to update. If a skill does not appear, restart OpenCode and check the path against [its skills docs](https://opencode.ai/docs/skills).

## Use

Ask for a workflow by name — “use `code-sweep` on `src/`” — or type its slash command in Claude Code, such as `/code:code-sweep`. Your assistant also picks most skills by itself when a request matches. In Claude Code, `refactor-interfaces`, `update-from-template`, and `deploy` start only when you type them.

## Plugins

### code

Any codebase, in any language. To choose between the sweeps, ask **would the fix change what a caller must know?**

| You want to fix | Run | Its reference skill |
| --- | --- | --- |
| **Implementations** — inside a body, callers unaffected | `code-sweep` | `code-smells` |
| **Interfaces and seams** — the shape callers see | `refactor-interfaces` | `codebase-design` |
| **Layout** — which folder, package, or app code lives in | `restructure` | `codebase-design` |
| **Docs** — the markdown a human reads | `docs-sweep` | `writing-docs` |

- **code-reviewer** (skill; Claude agent) — reviews one diff, branch, or pull request and ends in SHIP or CHANGES NEEDED.
- **diagnosing-bugs** (skill) — finds the cause of a hard bug or slowdown, starting from a repeatable failing check.
- **code-sweep** (skill) — lists verified defects by severity, then applies the ones you approve.
- **code-smells** (skill) — the catalog of defects, and of false positives to suppress.
- **refactor-interfaces** (skill) — draws up to five redesigns as an HTML report. **It commits the ones you pick**, one commit each, and never pushes.
- **restructure** (skill) — audits where code lives and what depends on what, plans the change in stages, from a few moves to a rewrite, then applies the stages you approve.
- **codebase-design** (skill) — the vocabulary for designing deep modules and laying out a repo.
- **docs-sweep** (skill) — plans what to cut, split, merge, or delete in your docs, then applies what you approve.
- **writing-docs** (skill) — the rules for a short, focused doc.
- **update-from-template** (skill) — pulls the latest [Copier](https://copier.readthedocs.io/) template changes into a project, or adopts a template in one that has none. Needs `uvx`, `pipx`, or a global Copier, and a clean git tree.
- **git-cleanup** (skill) — removes leftover branches and worktrees you approve, in one repo or a folder of them, and records each deleted branch so you can restore it.

### languages

How the principles in `code` are written in one language or framework. The stack each skill names is a default for new projects; a project's own choices outrank it. Installs `code` with it in Claude Code.

- **python-code** (skill) — types, boundaries, errors, async, and pytest, on uv, ruff, and ty.
- **typescript-code** (skill) — strict compiler settings, types that narrow, promises, and Vitest.
- **react-code** (skill) — where state lives, effects, loading and failure, focus, and component tests.
- **python-notebooks** (skill) — Jupyter notebooks that survive Restart & Run All.

### agents

For the LLM agents and assistants you build, in any framework. It reviews your application, not Claude Code's own setup.

- **harness-review** (skill) — finds why an agent loops, repeats itself, or acts wrongly, from its code and a trace of a real run, says what to remove, then applies what you approve. It makes no paid model call unless you ask.
- **agent-design** (skill) — the vocabulary and catalog: what the model should decide, what code should, and which worries to suppress.

### ops

Getting work out of the door, and keeping track of what is left.

- **deploy** (skill) — takes an app from its repo to production with GitLab CI and [Coolify](https://coolify.io), or repairs or rolls back a deployment it already has. It shows one plan and changes nothing until you approve, then releases and checks that the live site runs the new commit. Needs the `glab` CLI, authenticated, and `COOLIFY_URL` and `COOLIFY_TOKEN` in the environment. Your app's secrets stay with you: a script you run sends them.
- **issue** (skill) — files a bug, feature, task, or idea from any session in your backlog repo, after checking for duplicates and showing you the draft. Needs the `gh` CLI, authenticated, and an `ISSUES_REPO` env var set to that repo as `owner/name` (`CLAUDE_ISSUES_REPO` also works). There is no default.

### agent-rows

> Claude Code only. Once it is installed, remove `subagentStatusLine` from your settings: the mod draws in place of that command's output, so the command would keep running for nothing.

- **agent-rows** (mod) — shows what each subagent is doing, with its context, time, estimated cost, token activity, model, and effort. A `?` after the cost marks a model Claude Code had no price for. A flat yellow token line means the agent is waiting on a tool or stuck. `waiting` means it is held on background work, a plan's approval, or an agent it started.

### chat-outline

> Claude Code only, in the fullscreen terminal layout (`/tui fullscreen`): elsewhere Claude Code gives a mod no transcript to scroll.

- **chat-outline** (mod) — a column of dots at the right edge of the chat, one per prompt or skill command; those on screen are lit. Click a dot to jump to its prompt, and again for Claude's last answer to it; point at one to read the prompt and how the answer starts. In a long chat the prompts far from the screen share `⋮` marks, several to each: click one to go there and see its dots. `Alt+↑` and `Alt+↓` step through them from the input box. `/outline` hides or shows the dots, `/outline <text>` jumps to the last prompt that holds the text and keeps the dots of those that do. The dots appear once there are two prompts and the chat is taller than the screen, and take three columns of it; a subagent's chat and the `Ctrl+O` transcript have none. To scroll the diff panel's file list, use `Ctrl+↑` and `Ctrl+↓`.

## Contributing

Open an issue or PR to suggest a skill, fix a bug, or improve a description. [AGENTS.md](AGENTS.md) has the layout, the writing rules, and the checks to run.

## License

MIT — see [LICENSE](LICENSE). Some skills in `code` began as copies from [mattpocock/skills](https://github.com/mattpocock/skills), also MIT; its `THIRD_PARTY_NOTICES.md` lists them.

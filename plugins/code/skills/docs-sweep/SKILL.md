---
name: docs-sweep
description: "Condense a project's markdown docs — cut what does not matter, split docs that do two jobs, merge or delete what does not earn its place, and tighten what stays. Plans every doc first, then applies only what you approve. Use when the user says docs are too long, sprawling, duplicated, or stale, or asks to clean up a README or docs folder. Not for CLAUDE.md, AGENTS.md, or other agent instructions (claude-md-management), or docstrings and comments (code-sweep)."
argument-hint: "[conservative] [doc or subtree to narrow the sweep to — omit to sweep every doc in the project]"
allowed-tools: Read, Glob, Grep, Agent, Skill, Bash(git status *), Bash(git log *), Bash(git ls-files *), Bash(wc *)
---

# Docs Sweep

Make a project's docs short, focused, and worth reading — **plan first, apply only on approval**.

Sweep every markdown doc a human reads. The user's request may narrow it to a file or subtree; the process is the same.

**The first plan is the drastic one: it deletes everything the repo already says.** A plan the user must ask to cut further has failed. Sweep conservatively — keep prose describing behaviour, cut the rest — only when the user asks for it, and say so in the plan.

**Scope: prose outside the code.** Docstrings and comments belong to `/code-sweep`. Leave agent-facing instructions alone. Never edit generated output — name the source that needs the change instead.

## Phase 0 — Inventory

Load the `writing-docs` skill. List the docs in scope with their line counts, excluding generated, vendored, and agent-facing files. Read a few neighbouring docs for the project's conventions: heading style, voice, where docs live and what they are called.

For each doc write one line: **its reader and the question it answers.** A doc you cannot write that line for is a split, a merge, or a delete. Mark a doc **exempt** when its reader cannot read code — a compliance doc, a clinical risk register; the derivable test skips it.

**Output:** the inventory — doc, lines, reader, question, exempt or not.

## Phase 1 — Give each doc a verdict

Read every doc in full yourself. Past ~15 docs, fan out to general-purpose subagents when the host has them, **by group of docs, never by concern** — duplication across docs is invisible to an agent that sees one file. A subagent starts without the skills you loaded: give it the inventory lines for its group and the order to load the `writing-docs` skill itself (`code:writing-docs` in Claude Code). Paste that skill's Laws, Derivable or not, Cut, and Do not cut sections only where the host's subagents cannot load skills.

**Test every fact first** against `writing-docs` Derivable or not, and grep for each one you mark derivable — name the file that states it. Not found: keep it, or flag it.

| Verdict | Means |
| --- | --- |
| **Keep** | already earns its lines |
| **Tighten** | cut and reshape — same doc, same question |
| **Split** | two readers or two questions remain once the derivable content is gone — name each new doc and its question |
| **Merge** | fold into a named doc that answers the same question |
| **Delete** | answers nothing a reader asks, or only says what the repo already says |

**Delete before split or merge** — splitting derivable content moves the noise to a new file instead of removing it. Split and Merge include tightening. **Name the cuts by section and by `writing-docs` category**, and each derivable cut by the file that already states it — "reduce verbosity" is not a plan.

**Output:** a verdict and a cut list per doc.

## Phase 2 — Present the plan, then stop

One numbered item per doc that changes, entry point first, then by lines saved, so the user can answer "do 1, 3, 4":

- **Title** — imperative, names the doc: "Split `setup.md` into install and configuration"
- **Verdict**, and **lines now → expected**
- **Cut** — what goes, a few words each; for derivable content, where the repo says it
- **Moves** — for a split or merge: new files, what lands where, links to update
- **Corrections** — any kept line whose meaning must change to match the repo, as old → new. Never bury one inside a rewrite.
- **Flagged** — kept lines you could not verify, and facts that looked derivable but the repo does not state

Close with the Keep docs and the exempt docs, one line each, and the total lines now → expected.

**Then stop and ask which items to apply.** Edit nothing before an answer.

## Phase 3 — Apply, one doc at a time

1. **Move, never lose.** Every fact a reader needs survives somewhere — in another doc, or in the source that already states it. A cut removes noise, never the only copy of something true.
2. **Fix every link** into and out of what was split, merged, moved, or deleted.
3. **Match the project's form**, not your preference — style-only churn hides the real change in the diff.
4. **Apply only what was approved.** New ideas go in the report as follow-ups.
5. **Never run a doc's commands to check them** — they can install, delete, or deploy. Read the repo instead. Never edit code from here.

## Phase 4 — Report

- [ ] Docs changed — verdict and lines before → after each, plus the total
- [ ] Files created, merged, or deleted, and links updated
- [ ] Corrections, as old → new
- [ ] Approved items not applied, and why
- [ ] Flagged lines still unverified
- [ ] Follow-ups, and anything handed to `/code-sweep`

Do not commit unless asked.

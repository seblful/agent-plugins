---
name: restructure
description: "Audit how a repository is laid out — which folder, package, or app each piece of code lives in, and what may depend on what — then plan the change in stages, from a few moves to a full rewrite, and apply only the stages you approve. Use when the user asks for a better folder or project structure, wants to reorganize or restructure a repo, or wants a rewrite planned. Not for reshaping a module's interface (refactor-interfaces), defects inside a body (code-sweep), markdown docs (docs-sweep), pulling in a template's layout (update-from-template), or where to put one new file."
argument-hint: "[area to focus on, or the change the layout must make room for — omit to audit the whole repo]"
allowed-tools: Read, Glob, Grep, Agent, Skill, Bash(git status *), Bash(git log *), Bash(git ls-files *)
---

# Restructure

Put code where the next change will look for it — **audit first, plan in stages, apply only on approval**.

**Load the `codebase-design` skill** and use its vocabulary exactly; its [LAYOUT.md](../codebase-design/LAYOUT.md) holds the principles, signals, and false positives this workflow judges by.

**Scope test: does the fix move code to another folder, package, or app, or change which of them may depend on which?** Yes → in scope. Reshaping what callers must know → `/refactor-interfaces`. Fixing a body where it stands → `/code-sweep`. List those as handoffs. A move that needs a new interface first names it as its own stage.

**Expect to keep most of it.** No layout is perfect in advance, and every move costs open branches, links, and history. A plan that moves everything has usually found a taste, not a problem.

## Phase 0 — Bound it and take a baseline

- **Bound it.** The source directories, and the exclusions: vendored and generated code, build output.
- **Read the project's own rules** — its assistant instructions, architecture docs, decision records, and any import rules its linter enforces. A layout chosen on purpose is not a finding until its reason is gone.
- **Learn what comes next** — the roadmap, open tasks, what the user says they are about to build. **A layout is only good for the changes it will meet.**
- **Baseline.** Find the test, type-check, lint, and build commands, run them, and record which are green. Uncommitted work → plan anyway, and say it must be settled before anything moves.

**Output:** scope, rules in force, the next likely changes, and the baseline.

## Phase 1 — Map

- **Folders** — each one's job in a line, with its size. A folder whose job takes two lines is a suspect.
- **Dependencies** — which folders import which, and every cycle. Use the project's own import checker when it has one.
- **Change** — which folders are edited together. From the repo root:

```bash
git log -n 300 --format=@%h --name-only -- <source dirs> | awk '/^@/{if(k)print k;k="";split("",s);next} NF{if(!sub("/[^/]*$",""))$0=".";if(!($0 in s)){s[$0];k=k" "$0}} END{if(k)print k}' | sort | uniq -c | sort -rn | head -20
```

- **Three probes** — the last feature, the last fix, and the next planned change. For each, list every place it touched or will touch. **This is the evidence that matters most**: it shows what the layout costs, not how it looks.

A large repo → fan out to general-purpose subagents by area, each told to load the `codebase-design` skill itself (`code:codebase-design` in Claude Code) and read its `LAYOUT.md`. Draw the dependencies between areas yourself; no subagent sees them.

**Output:** the map and the three probes.

## Phase 2 — Judge

Check the map against the Signals in `LAYOUT.md`. Keep a candidate only if it is **real** (you saw the import or the commit), **consequential** (you can name a change it makes harder, or a dependency it lets in), **worth its churn**, and not on the *Not a finding* list.

Then pick the smallest verdict that fixes what is left:

| Verdict | When |
| --- | --- |
| **Keep** | ordinary changes land in one place and dependencies point one way |
| **Move** | the shape is right and a few pieces are in the wrong home |
| **Regroup** | the grouping axis is wrong: most changes cross most folders |
| **Rewrite** | no series of working steps reaches the target, because the data model or the runtime itself is wrong |

**A rewrite throws away what nobody wrote down** — every fix, edge case, and check the old code earned. When the user asks for one and the evidence says less, tell them once, with the evidence, and offer the smaller plan. If they still want it, plan it as replacement piece by piece, each behind an interface that keeps working — never a long-lived branch and a switch at the end.

**Output:** the verdict and its candidates.

## Phase 3 — Present the plan, then stop

1. **Verdict** — one sentence, and what the probes showed.
2. **Target** — the tree, only as deep as you are deciding, each folder with its job, and the dependency rule in one line.
3. **Today → target** — a row for everything that moves, merges, splits, or goes. In a rewrite, a row for **every** module: the one without a row is the one that gets lost.
4. **Must not change** — public interfaces, stored data, commands, addresses — and the check that shows each one did not. No check → writing it is the first stage.
5. **Stages**, numbered. For each: what moves, the signal it answers, what else names the old path (build, CI, containers, scripts, docs, assistant instructions), and the check that proves it. **Every stage leaves the repo working, and the user can stop after any of them.** Cheap and independent first; the lint rule that keeps the new shape goes in with the move that makes it true.
6. **Later, when it is needed** — changes that wait, each with its trigger. Never build a folder for one now.
7. **Left alone** — what looks wrong and is not, one line each, and the handoffs.

Verdict **Keep** → items 1, 6, and 7 are the whole answer. Say it and finish.

Never write "cleaner" or "more scalable": name the change that now touches fewer places. Give the plan in the conversation; offer to save it as a file when it will outlive the session.

**Then stop and ask which stages to apply.** Move nothing before an answer.

## Phase 4 — Apply, one stage at a time

1. **Start from a clean tree**, else stop and ask.
2. **Move, then edit — never both in one stage.** A move carries only the edits it forces: imports, paths, config. Mixed with a rewrite, the review sees a new file and the history is gone.
3. **Search the whole repo for the old path** when you think you are done — strings, config, CI, docs. Dynamic references do not fail at build time.
4. **No forwarding module left behind** unless something outside the repo imports the old path; then say when it goes.
5. **Re-run the baseline.** Red that the stage caused and you cannot fix → undo the stage and say why.
6. **The code does not fit the plan** → stop and bring it back. Never improvise a second layout.

## Phase 5 — Report

- [ ] Stages applied, with the verification result after each
- [ ] The probes again: places touched before → after
- [ ] Proof for each *must not change* item
- [ ] Stages not applied, and why
- [ ] Follow-ups and handoffs

Do not commit unless asked. When asked, one commit per stage, so each can be reviewed and reverted alone.

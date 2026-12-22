---
name: harness-review
description: "Review the harness of an LLM agent or assistant you are building — what the prompt, the tools, and the code each decide, what context each model call gets, how state changes — from its code and any trace of a real run, list verified findings and what to remove, then apply only the ones you approve. Use when the user asks to analyze, simplify, or redesign an agent's harness, make an agent more reliable, deterministic, or flexible, or find out why it looped, repeated itself, or chose the wrong tool. Not for the coding assistant's own setup such as CLAUDE.md or plugins (claude-md-management), an ordinary bug or slowdown (diagnosing-bugs), or defects in code around no model (code-sweep)."
argument-hint: "[agent, flow, or trace to narrow the review to — omit to review the whole harness]"
allowed-tools: Read, Glob, Grep, Agent, Skill, Bash(git status *), Bash(git log *), Bash(git ls-files *)
---

# Harness Review

Find why an agent misbehaves, or why its code is harder than its job, in what surrounds the model — **review first, apply only on approval**.

**Load the `agent-design` skill** and use its vocabulary exactly. Name things in the project's own domain terms.

**Scope: the application's harness.** "My harness" in a repo that calls a model means that application, not the assistant you run in.

| Finding | Belongs to |
| --- | --- |
| A defect inside a body, unrelated to the model | `/code-sweep` |
| A shallow module or wrong seam in the harness code | `/refactor-interfaces` |
| The model's quality on a task the harness serves correctly | an eval, or another model |

## Phase 0 — Establish the job and the evidence

**The job.** From the project's spec, docs, and instructions, write down who uses the agent, what it must achieve, and what must never happen. Nothing written → derive it from the code and mark it as your reading. **Without the job you cannot say which part is unneeded.** Read the decision records too: a deliberate choice reported as a flaw costs the review its credit.

**The evidence.** Look for recorded runs: a trace the user gave, the project's observability store, logs, eval results. A run the user complains about comes first. No runs → say that this reviews the design, not the behaviour.

**Never start a paid model call or an eval run unasked.** Reading, replaying recorded calls against the code, and the free tests are enough for most findings. When only a paid run would settle one, name it and its size.

**The baseline.** Find the project's test, type-check, and lint commands, run them, and record which are green now.

**Output:** the job, the must-nevers, the evidence at hand, and the baseline.

## Phase 1 — Map one turn

Follow one real turn from input to delivered reply, in the code, and write down:

- **The path** — a diagram of a dozen lines: what assembles the context, which model is called, what its tools reach, what changes state, who sends the reply.
- **The decisions** — each choice on that path, its owner today (instructions, tool text, code, or nobody), and its `path:line`.
- **The context** — per model call: what it sees, its rough size, and what it is asked about but not shown.
- **The state** — each field, who writes it, and when.

Several models or modes → map the second one only where it differs.

**Output:** the map. Most findings are already visible in it: a decision with two owners, a field with five writers, a call that cannot see the state.

## Phase 2 — Look with the five lenses

Work through the five sections of `agent-design`. **Harness defects sit between the parts**, so read the whole path yourself. Only when it does not fit, give general-purpose subagents one lens each, never one file each, with the map, the job, and the order to load the `agent-design` skill itself (`agents:agent-design` in Claude Code).

**With a trace, walk it turn by turn:** what came in, what the model saw, what it did, what the code answered. Stop at the **first** wrong step, not at the one the user noticed, and ask:

> **Given what it saw, was the model's move reasonable?**
> **Yes** → the harness is at fault. **No** → look at the instructions, then at the model.

**Then subtract.** For every stage, check, flag, and special case, name the requirement or the recorded failure that asks for it. None → a candidate for removal. **A review that only adds has done half the job.**

**Output:** candidates, not findings.

## Phase 3 — Verify every candidate

Keep a candidate only if it is:

- **Real** — you read the code path or saw it in a trace.
- **Consequential** — you can name the input that goes wrong, or the change it makes harder.
- **The harness's** — the fix is in code, a tool, the context, or the instructions.
- **Not a lateral move**, and not on the *Not a finding* list of `agent-design`.

**Reproduce it without the model where you can:** feed the recorded or crafted tool arguments to the code and read the answer. Label each finding **replayed**, **seen in a trace**, or **read only**, so the user knows how far to trust it.

**Severity:** `High` — a wrong, repeated, or unpermitted action; a broken must-never; a security hazard. `Medium` — loops, dead ends, lost or contradictory information. `Low` — cost, and machinery nobody needs.

## Phase 4 — Report, then stop

In the conversation, in this order:

1. **Verdict** — two sentences: where the failures come from, and whether the split between model and code is right. Say so plainly when it is.
2. **The map** — the diagram, and the decisions that have no owner or more than one.
3. **Findings**, numbered in one sequence, highest severity first. For each: an imperative title, its evidence label, the `path:line` or trace, what the user of the agent experiences, the cause, the fix **and where it lives**, and the check that will prove it.
4. **Remove** — numbered on in the same sequence: what goes, and what it was protecting against.
5. **Keep** — checks that look redundant and are not, one line each, so nobody deletes them later.
6. **Start with** — the first batch, in one sentence.

**A fix that is only a prompt edit says why code cannot hold it.** Never write "more robust" or "smarter": name the input that now ends differently.

**Then stop and ask which to apply.** Edit nothing before an answer.

## Phase 5 — Apply, one finding at a time

1. **A failing check first** — a replay of the recorded run, or a test of the step with a crafted action. It needs no model.
2. **Never change the instructions and the code in one step.** A changed result must be attributable.
3. **Fix the cause, not the phrase.** A clause that answers one transcript is the next patchwork.
4. **Re-run the baseline after each.** Red → revert and diagnose.
5. **An edit to the instructions is unproven until runs show it.** Say so, and offer the eval with its cost.

## Phase 6 — Report

- [ ] Findings applied, each with the check that went from red to green
- [ ] Behaviour changes, as old → new
- [ ] What was removed
- [ ] Approved findings not applied, and why
- [ ] What still needs a real run to prove, and handoffs

Do not commit unless asked.

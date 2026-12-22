---
name: agent-design
description: "Framework-agnostic vocabulary and catalog for the harness of an LLM agent — the prompts, tools, context, state, and control flow around the model — what the model should decide and what code should, the signals of a harness that misbehaves, and the false positives to suppress. Use when designing or changing an agent, its tools, or its prompts, when harness-review runs, or when the user asks whether something belongs in the prompt, a tool, or the code. Not for implementation defects (code-smells), module shape (codebase-design), or how one agent framework's API works."
---

# Agent Design

**The harness is everything around the model.** Most agent failures start there: the model read the situation sensibly, and the harness gave it no way to say so, hid what it needed to see, or handed it a wrong answer to repeat. Look there before rewording a prompt.

Everything here holds for any framework, provider, and channel — chat, voice, batch, or background. Map each signal to the stack in front of you.

## Glossary

**Use these terms exactly.**

| Term | Means |
| --- | --- |
| **Harness** | the application's own code and text around the model: instructions, tools, context, state, control flow, limits. Not the coding assistant you run in |
| **Turn** | one round: input arrives, the model acts, tools answer, a reply is delivered |
| **Decision** | a choice that changes what happens next. Its **owner** is the model or code |
| **Rule** | what must hold whatever the model says |
| **State** | what the run knows so far: facts gathered, options offered, the question pending, actions done |
| **Context** | what one model call sees: instructions, state, tool results, history |
| **Escape hatch** | an explicit way for the model to report that nothing on offer fits |
| **Dead end** | a reply that leaves the model or the user no next step |
| **Trace** | the record of one run: inputs, calls, results, state |

## Principles

- **The model reads and writes; code rules.** The model turns open-ended input into structured meaning, and results into open-ended language. Code holds what must be true. A rule that lives only in a prompt is broken on some turn.
- **One owner per decision.** Split a decision between prompt, tool text, and code, and the three will disagree.
- **The simplest shape that works** — one call, then a fixed workflow, then one agent with tools, then several agents. Step up only when a recorded failure demands it. Every part assumes something the model cannot do alone; those assumptions expire, so re-test them when the model changes.
- **The model acts on what it sees.** If it must answer for the state, show it the state.
- **Every reply steers.** A tool result says what happened, where things stand, and what can come next.
- **Traces over theories.** One real failed run outranks any number of plausible worries.

## Where it belongs

| It is | Put it in | Otherwise |
| --- | --- | --- |
| Judgement over open-ended input — intent, relevance, tone | the model | keyword rules that miss the next phrasing |
| Something that must always hold — permission, limit, order, money | code, at the point of action | it holds until the turn it does not |
| A sequence that never varies | code, as a workflow | variance and cost, for no choice |
| Role, goal, tone, how to weigh trade-offs | the instructions | behaviour nobody can find or edit in one place |
| How and when to use one tool | that tool's description | the instructions grow with every tool |
| A fact that changes during the run | state, rendered into each call | the model acts on how things were at the start |
| A fact few turns need | a tool that fetches it | it dilutes every other turn |
| An exact value — amount, date, name, identifier | state, carried to the output by code | each rewording can change it |

---

## 1. Decisions and control

- **Rule only in the prompt** — "never", "always", "confirm first", with nothing in code that refuses. → Enforce it where the action happens; keep the sentence as the explanation.
- **Split decision** — the same choice made in the instructions, a tool's reply, and code. → One owner; the others report to it.
- **Model as glue** — the model copies identifiers between calls, chains two calls that always go together, or settles a condition code already knows. → Do it in code; one tool for the pair.
- **Code as reader** — word lists or patterns deciding what a person meant. → Let the model report the meaning in a typed field.
- **Unbounded run** — no cap on steps, time, or spend, or a cap the client can change. → Enforce it on your side, and define how a capped run ends.
- **Unasked machinery** — a stage, memory, extra agent, or retry that no requirement and no recorded failure asks for. → Remove it, and re-run the checks.

## 2. Tools

- **No escape hatch** — every input must fit the declared fields, so what fits nowhere lands in the nearest wrong one. → An explicit "something else" that returns where things stand, and is logged.
- **One field, two meanings** — absence read as a signal, or one flag for two intents. → A field per meaning; leaving one out never means anything else.
- **Overlapping tools** — two tools fit the same request. → Merge them, or draw the line in both descriptions.
- **Silent drop** — an unknown or invalid part of the input ignored, or replaced by a default. → Refuse that part with its reason; keep the rest.
- **Dead end** — an opaque error, an empty result, a question that names no options, a yes/no question whose "yes" leads back to it. → Say what was wrong, what holds now, and what is possible.
- **Unsafe repeat** — an action with side effects that runs again on a retry or a second confirmation. → Remember the outcome; a repeat returns the first answer.
- **Oversized result** — raw records, internal identifiers, unbounded lists. → Return what the next decision needs; filter and page the rest.

## 3. Context

- **Blind model** — asked about something it was never shown: what was offered, what is pending, what already happened. → Return the current state with every result.
- **Stale context** — facts written into the instructions at the start that have changed since. → Render them from state on each call.
- **Contradiction** — two instructions that cannot both hold, one rule in two wordings, an example that breaks the rule. → One statement, in one place.
- **Patchwork prompt** — a clause per past bug, each an exception to the last. → State the principle, show a few varied examples, and move the rules into code.
- **Everything, always** — material few turns need, loaded on all of them. → Load it on demand.
- **Relay loss** — a value reworded at each hop between models, or between model and user. → Carry critical values word for word; remove hops.
- **Untrusted text as instruction** — a document, web page, or tool output that can steer a model holding tools that act. → Mark it as data, and limit what that turn may do. *(A security finding.)*

## 4. State and time

- **State in the transcript** — what was agreed lives only in the history, so each call infers it again. → Explicit state, in one place.
- **Scattered state** — many fields written by many helpers, and nobody can say what is possible now. → One state value, changed by one step: state and action in, new state and reply out.
- **Order dependence** — parallel calls that each save as they land, so the outcome turns on which finishes first. → Apply one turn's calls as a batch.
- **Recorded, not delivered** — state says offered, asked, or done, while a timeout or interruption kept it from the user. → Record on delivery, or answer from what was recorded.
- **Consent without a question** — a "yes" accepted in the same turn as its question, or to a question other than the one asked. → Count it only as the reply to exactly what was put to the user.

## 5. Evidence

- **Happy-path checks** — every test user cooperates. → Add those who change their mind, go off topic, answer something else, or leave halfway.
- **Failure without a case** — a bad run fixed by an edit, with nothing that replays it. → Replay its recorded calls against the code; a harness bug needs no model to reproduce.
- **Invisible branch** — the model alone decides something, and the trace does not show it. → Have it report the choice in a field.
- **Unchecked judge** — model-graded scores nobody compared with human verdicts, or one run read as a result. → Check the judge on labelled cases; repeat runs.
- **Wrong target** — grading exact words or one path where several are right. → Grade the outcome and the final state.

---

## Not a finding

- A rule stated in the instructions **and** enforced in code. The sentence explains; the code guarantees.
- A fixed workflow, or a single call with no tools. That is the right answer to a fixed problem.
- Missing memory, planning, or extra agents. **Absent machinery is not a defect.**
- A long prompt whose parts are all used and agree. Length alone is not a finding; noise and contradiction are.
- A second check just before an irreversible action.
- Fixed wording where the exact words matter — consent, a legal notice, a read-back.
- Replies that vary in wording while the outcome holds.
- One odd reply with no cause in the harness. Repeat the run before believing it.
- A model, provider, or framework choice you would have made differently, unless a trace shows it failing.

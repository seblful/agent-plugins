# Layout

How the vocabulary in [SKILL.md](SKILL.md) applies one level up — to folders, packages, and apps. **A folder is a module**: its interface is whatever the rest of the repo imports from it.

## Principles

- **What changes together lives together.** Locality at the scale of the repo: an ordinary change should land in one place, and its place should be guessable from its name.
- **Dependencies point one way** — from what assembles, through what does the work, to what is shared. Work that needs two folders sits above both, not inside one.
- **Wiring sits at the edge.** The code that assembles the parts — an app factory, a command line, a worker's entry — may import everything, and nothing imports it.
- **Split on evidence.** A package or an app earns its split when something real differs across it: how it is deployed, who owns it, what it depends on. Until then it is a folder.
- **Name folders for the domain**, not for the kind of file. A reader looks for the thing, not for its pattern.

## The grouping axis

| Group by | Fits when | Costs |
| --- | --- | --- |
| **Layer** — interface, logic, storage | the code is small, or a strict rule between layers matters more than anything | one feature touches every folder |
| **Feature** — an area of the domain | most changes add or alter one feature, from top to bottom | shared code needs a home and a rule |
| **Deployable** — apps over shared packages | parts ship, scale, or install separately | build and version wiring |

Mixing them is normal: deployables outside, features within, layers inside a feature that needs them. **Mixing two at one level is the problem** — nobody can say where the next file goes.

## Signals

- **Scattered change** — one ordinary change edits many folders. → Regroup by what changed together.
- **Wrong-way import** — shared code imports a feature, or logic imports its delivery. → Move the piece that points the wrong way.
- **Cycle** — two folders import each other, sometimes hidden by an import inside a function. → Find the one piece that causes it and move it above both, or below. Merge the two only when neither means anything alone; a cycle by itself does not prove that.
- **Two jobs, one folder** — its parts change for different reasons and never together. → Split it.
- **One job, two folders** — the same decision made in both. → Merge it into the one that owns the decision.
- **Grab-bag** — a `utils` or `common` whose contents share only being shared. → Move each piece to its one user, or to a folder named for its subject.
- **Reach-in** — outside code imports from deep inside a folder, past what it means to expose. → An interface at its edge (`/refactor-interfaces`), or move what they reach for.
- **Leaked detail** — one vendor, client, or source named inside the general part. → Move it behind the seam it belongs to.
- **Wrong cargo** — test data, samples, or developer tools inside what ships. → Out of the shipped package.
- **Tests as a library** — test files importing from each other. → A support folder for what they share.
- **Empty structure** — a layer that only forwards, a package with one file, a folder made for later. → The deletion test.
- **Unenforced rule** — a dependency rule written down and checked by nothing. → A check in the project's linter; without one the layout drifts back.
- **Stale map** — docs or assistant instructions naming paths that moved. → Fix them with the move.

## Not a finding

- A place the framework, build tool, or packaging format requires.
- Config files at the root, where their tools and the next reader look for them.
- Layer folders in a small codebase whose changes stay local.
- A large folder of files of one kind, found by name.
- Similar files in two apps that ship separately.
- A folder missing for a feature nobody has started.
- Any difference from a template, an article, or another repo that costs this one nothing.

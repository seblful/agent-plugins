---
name: deploy
description: "Take an app from its repository to a proven production deploy on Coolify through GitLab CI — audit the app, the pipeline, and the server, show one plan, then on approval make the app deployable, create or repair its Coolify application, wire the deploy job, release, and prove the live site runs the new commit. Use when the user wants to deploy an app, set up or repair its GitLab and Coolify deployment, find out why a deploy failed, or roll one back. Not for other hosts or CI systems, looking after the server itself, or a bug in an app that deployed fine (diagnosing-bugs)."
argument-hint: "[what to do: release, rollback, or what is wrong — omit to audit and propose]"
disable-model-invocation: true
allowed-tools: Read, Glob, Grep, Bash(git status *), Bash(git log *), Bash(glab auth status *), Bash(glab ci lint *), Bash(glab ci status *)
---

# Deploy

Get one app live on Coolify from GitLab, whatever it is written in. **It is deployed when the live address names the new commit, and not before**: a green job, a finished build, and a 200 all happen while the old version still serves.

Paths here are relative to this file. **Read all three references before the audit**: it checks their rows.

| File | Holds |
| --- | --- |
| [references/app-contract.md](references/app-contract.md) | what an app must do to be deployable, and how to prove it locally |
| [references/coolify.md](references/coolify.md) | every Coolify call, its payload, and the server's traps |
| [references/gitlab.md](references/gitlab.md) | every GitLab call: runner, branches, deploy key, job, variable, release |

## Rules for every phase

- **One app.** A Coolify token usually reaches every app of the team. Before the first write, name the target's UUID, name, and repository to the user. Never change a resource whose repository is not this one.
- **Secrets never pass through you.** Refer to `$COOLIFY_TOKEN` by name and never print it. Call Coolify only through [scripts/coolify.sh](scripts/coolify.sh), which keeps the token out of arguments and masks secrets in replies. Never read a `.env` file: the user sends its values with [scripts/push-env.sh](scripts/push-env.sh).
- **Approval covers what the plan lists, commits and the release included.** Anything it does not list goes back to the user first.
- **Never, even when approved in general:** delete a resource, volume, or database; force-push; publish a database port; loosen a check or a health check to get a green job.
- **Take every value from the audit** — host, branch, runner tag, port, domain — never from another project or from memory.

## Phase 0 — Audit, changing nothing

**Access first.** `glab auth status` for the repo's host, then `sh scripts/coolify.sh GET /version`. No `COOLIFY_URL` or `COOLIFY_TOKEN` → give the user the steps in *Access* of [references/coolify.md](references/coolify.md) and stop; without the server the audit is a guess.

**Then the checkout.** Compare it with the remote (`git ls-remote origin`): an old copy gives an audit of code that is not what runs. Behind → read the files at the remote's commit, and update before Phase 2.

Then collect, side by side:

| Side | Facts |
| --- | --- |
| **App** | what it is (web service, static site, worker, several of them), start command, port, health endpoint, what it stores and where, databases, background work held in memory, the variable names it reads, and who can open it: a login, or anyone |
| **GitLab** | default and working branch and their protection, an online runner and its tags, the jobs that gate a release and whether they ever ran, any deploy job, CI variable **names**, deploy keys, webhooks |
| **Coolify** | the application whose repository is this one, its settings against the table in the reference, variable names, the last deployments |
| **Live** | what the address answers now, and which commit it names |

The state picks the work:

| State | Run |
| --- | --- |
| no Coolify application for this repo | every phase |
| an application, but a contract row, a setting, or the job is missing | only the phases with a failing row |
| nothing missing | Phase 5, release |
| the last deploy failed | *When a deploy fails*, then whatever row caused it |
| the user asked to go back | *Roll back* |

**Not a finding:**

- UUIDs, addresses, and Coolify's URL written in the CI file. They deploy nothing without the token, and a reviewer can read them.
- Coolify's dashboard health check switched off while the image has a `HEALTHCHECK`. That is the right way round.
- A deploy script that differs from the template but already waits for the live commit. Leave it, unless the user wants them the same.
- A manual deploy job, no staging environment, a few seconds of downtime on a Compose app. Choices, not faults.
- A runner that takes only protected branches. It is a finding when a branch whose tests gate a release is unprotected, as they then never run; protect that branch, and leave the runner as it is.
- A CI token that is protected and masked, but not hidden or not limited to one environment. Offer it; do not insist.

**Output:** one table — row, what is there, what is needed — with the evidence for each: a `path:line`, a reply, a job.

## Phase 1 — Plan, then stop

Show, in this order:

1. **Target** — application name, Coolify project and server, branch, address, and the UUID when it exists.
2. **Changes** — files in the repo; writes to Coolify; writes to GitLab. One line each.
3. **What the user will notice** — downtime, a changed address, a branch that becomes protected.
4. **What only the user can do** — the CI token, the secret values by name, DNS when no wildcard record covers the address.
5. **Questions the repo cannot answer**, in one go, each with the answer you would pick:

| Ask | Default |
| --- | --- |
| Address | the pattern the server's other apps use |
| Deploy on every green default branch, or by a button? | on every green one; a button when people demo the app live or a deploy interrupts them |
| Who may open it? | whoever its login lets in; with no login, a password before anything that costs money or shows private data goes live |
| May the old and new version run side by side for some seconds? | yes; no when the audit found a queue, a scheduler, or a lock held in memory. **Say what "no" costs**: a gap at each deploy, and a broken version takes the app down, because the old one is stopped first |

**Then stop.** Write nothing, in the repo or on a server, before the user says yes.

## Phase 2 — Make the app deployable

Work through [references/app-contract.md](references/app-contract.md) and change only the rows that fail, in the project's own style. A new endpoint or a changed start-up gets a test like its neighbours.

**Output:** every row passing, or named as accepted by the user.

## Phase 3 — Prove the image locally

Build it, run it, wait for *healthy*, and read the commit from its health endpoint, with the commands at the end of the same reference. A build that fails here costs a minute; on the server it costs a release.

No Docker → say so, and report the image as unproven until the first deploy.

## Phase 4 — Prepare Coolify

Follow [references/coolify.md](references/coolify.md): find or create the project and the application, then its storage, database, and settings. Then hand the user the `push-env.sh` line for their secrets and wait. **Create with `instant_deploy` off**, so nothing starts before its variables exist.

Read back what you wrote. **Output:** the UUID, and the settings table with every row right.

## Phase 5 — Wire GitLab and release

Follow [references/gitlab.md](references/gitlab.md): deploy key, runner, protected branches, [templates/deploy.sh](templates/deploy.sh) copied to `deploy/deploy.sh` as it is, the job from [templates/deploy.gitlab-ci.yml](templates/deploy.gitlab-ci.yml), the token. Lint the CI file. Then release the way this project releases, and watch the pipeline to its end.

**Check the live address yourself afterwards**: it names the commit, and the app's main page or call works.

## When a deploy fails

Read before changing anything: the job's log, the deployment's status, the live address. The old version usually still serves, so there is time; not on Compose, nor where two versions may not overlap, so there offer the rollback first.

| The job says | Look at |
| --- | --- |
| stuck, no runner | the branch is unprotected, the tag is wrong, or the runner's machine is off, even when GitLab shows it online; the code is not at fault |
| `COOLIFY_TOKEN is required` | the variable is protected or scoped, and this branch or environment does not match |
| `rejected COOLIFY_TOKEN` | expired or mistyped, or its owner lost the role that made it |
| ended as `failed` | its log, at the printed address; you need the user for it, as logs take a token with `read:sensitive` |
| finished, commit not in the reply | the endpoint does not return `SOURCE_COMMIT`, the address belongs to another app, or a proxy caches it |
| not proven live after the timeout | the container never became healthy, or the build is slower than `DEPLOY_TIMEOUT` |

**One cause, one fix, one release.** Stop after the same failure twice, or three failed releases, and hand over what you know. A bug in the app itself → `diagnosing-bugs` when it is installed.

## Roll back

Confirm the target commit with the user, then follow *Roll back* in [references/coolify.md](references/coolify.md). **Check migrations first**: an older version may not run on a newer schema, and then going back means fixing forward or restoring a backup, which is the user's call. The next release of the default branch puts the newer code back, so the revert belongs in the repo as well.

## Report

- [ ] The address, the commit it names, and how you checked
- [ ] What changed: files, Coolify, GitLab
- [ ] How the next release starts, and the rollback for this one
- [ ] What is unproven, accepted, or left for the user: backups, monitoring, a token's expiry date

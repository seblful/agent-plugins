# GitLab

Run `glab` inside the repo; it takes the host and the project from the remote, and `:id` in an API path means this project. A `GITLAB_TOKEN` in the environment replaces the stored login, which explains a sudden 401.

## Read

```bash
glab api projects/:id | jq '{default_branch, merge_method, remove_source_branch_after_merge, only_allow_merge_if_pipeline_succeeds}'
glab api projects/:id/protected_branches | jq -r '.[] | [.name, .allow_force_push] | @tsv'
glab api projects/:id/runners | jq -r '.[] | [.id, .description, .status, .runner_type] | @tsv'
glab api runners/<id> | jq '{tag_list, run_untagged, access_level, status, contacted_at}'
glab api 'runners?per_page=100' | jq -r '.[] | [.id, .description, .status] | @tsv'      # every runner you may assign
glab api 'projects/:id/pipelines?per_page=5' | jq -r '.[] | [.id, .ref, .status, .sha] | @tsv'
glab api projects/:id/pipelines/<id>/jobs | jq -r '.[] | [.name, .status, .failure_reason] | @tsv'
glab api projects/:id/hooks | jq -r '.[] | [.id, .url, .push_events] | @tsv'
glab api projects/:id/variables | jq -r '.[] | [.key, .protected, .masked, .hidden, .environment_scope] | @tsv'
glab api projects/:id/deploy_keys | jq -r '.[] | [.id, .title, .can_push, .fingerprint_sha256] | @tsv'
```

**Keep that `jq` filter on the variables**: the bare reply holds their values.

## Prepare

| Need | Call | Mind |
| --- | --- | --- |
| Coolify can clone | `glab deploy-key add -t coolify`, with the `public_key` from Coolify on stdin | read-only: never add `--can-push`; a key that another project has is joined, not copied |
| A runner | `glab api projects/:id/runners -F runner_id=<id>` | takes Maintainer on both projects; the runner's tag must be in the job |
| The default branch is protected | `glab api projects/:id/protected_branches -f name=<branch> -F push_access_level=40 -F merge_access_level=40` | 40 is Maintainer; force push stays off. A protected runner and a protected variable both need it |

A job that waits for a runner is a missing tag, an unprotected branch, or a machine that is off, not broken code. **`online` is no proof that the machine is up**: GitLab keeps showing it long after the last contact. Compare `contacted_at` with the time now; minutes old is fine, half an hour is not, and only the runner's owner can wake it.

## The deploy job

1. Copy the script as it is, [../templates/deploy.sh](../templates/deploy.sh) → `deploy/deploy.sh`. Its third line has the version, so a later run can tell whether to replace it. Every difference between projects is a variable in the job.
2. In a repo edited on Windows, add `*.sh text eol=lf` to `.gitattributes`. With CRLF the job fails on its first line.
3. Merge the job from [../templates/deploy.gitlab-ci.yml](../templates/deploy.gitlab-ci.yml) into the project's file: its stage names, its anchors, its comment style. Leave the existing jobs alone, except when no runner takes them: then set the runner's tag once, under `default:`, or the jobs in `needs` hold the deploy forever.
4. `needs` lists **every** job that must pass. A job left out does not hold the deploy back.
5. Lint, then ask which jobs the default branch would get, as a valid file can still produce no deploy job:

```bash
glab ci lint                                                      # the file as it is on disk
glab api 'projects/:id/ci/lint?dry_run=true&dry_run_ref=<branch>&include_jobs=true' | jq '{valid, errors, jobs: [.jobs[]?.name]}'      # once pushed
```

No test job at all → tell the user that nothing stands between a push and production, and offer to add the project's own test command as a job.

**Not a finding:** `allow_failure: true` on a *manual* deploy. Without it, each pipeline waits at the button and never ends.

## The token for CI

Only the user can make it, so give them these steps with the names filled in, and wait:

1. Coolify → **Keys & Tokens → API Tokens → New token**. Permissions `deploy` and `read`. Access: **Selected**, only this application. An expiry date.
2. Copy only what comes after the `|`. It works alone, and GitLab cannot mask a value with `|` in it.
3. GitLab → the project → **Settings → CI/CD → Variables → Add variable**: key `COOLIFY_TOKEN`, **Masked and hidden**, **Protect variable** on, environment scope `production`.

Then check that the name is there, with its flags. Never ask for the value, and never reuse the token from your own environment: that one can change every application.

## Release

- Use the project's own path: its working branch, its merge request, its commit style.
- A merge request from a long-lived branch such as `develop` must not delete it: `glab mr create --remove-source-branch=false`.
- Pin what was reviewed: `glab mr merge <id> --sha <head>`. It merges when the pipeline has passed.
- Watch the default branch: `glab ci status --branch <default> --wait`. A manual job starts with `glab ci trigger deploy --branch <default>`, and only once the user has agreed to this release.
- A pipeline from before the newest push refuses to deploy. That is the guard at work: use the newer pipeline.

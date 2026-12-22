# Coolify

Written against Coolify 4.7. `GET /version` names the server's; when a call here answers 404 or 422, read that version's API reference and do not guess. All calls go through the wrapper:

```bash
sh scripts/coolify.sh GET /applications/<uuid>
sh scripts/coolify.sh POST /projects body.json      # or - to read the body from stdin
```

It prints the reply with every secret masked and exits 1 on an HTTP error. Pipe long replies through `jq`; on Windows it ends lines with `\r\n`, so add `| tr -d '\r'` before you keep a value.

## Access

The user does this once; there is no API for it.

1. Coolify → **Keys & Tokens → API Tokens → New token**, with `read`, `write`, and `deploy`, and an expiry date. Leave out `delete`, `read:sensitive`, and `root`: this skill never needs them.
2. Put `COOLIFY_URL` and `COOLIFY_TOKEN` in the assistant's environment. In Claude Code that is the `env` block of `~/.claude/settings.json`, never a project's settings file, which gets committed. Then start a new session.

| Probe | Answer | Means |
| --- | --- | --- |
| `GET /version` | 200 | the token works and can read |
| `GET /deploy` | 405, printed as `FAIL` | it can deploy; this deploys nothing, as only `POST` does. Run it on its own, since it exits 1 |
| either | 401 | wrong or expired token |
| either | 403 | a missing permission, the API switched off, or an address that is not allowed |

Without `write`, the first create answers 403. This token is the user's; **CI gets its own**, see [gitlab.md](gitlab.md).

## Find the application

```bash
sh scripts/coolify.sh GET /applications | jq -r '.[] | [.uuid, .name, .git_repository, .git_branch, .build_pack, .fqdn, .status] | @tsv'
sh scripts/coolify.sh GET '/deployments/applications/<uuid>?take=5' | jq -r '.deployments[] | [.status, .commit, .created_at] | @tsv'
sh scripts/coolify.sh GET /applications/<uuid> | jq '. + .settings | {name, git_repository, git_branch, build_pack, fqdn, docker_compose_domains, ports_exposes, ports_mappings, health_check_enabled, limits_memory, is_auto_deploy_enabled, is_consistent_container_name_enabled, include_source_commit_in_build, stop_grace_period, connect_to_docker_network, custom_docker_run_options}'
sh scripts/coolify.sh GET /applications/<uuid>/storages | jq -r '.persistent_storages[]? | [.name, .mount_path] | @tsv'
sh scripts/coolify.sh GET /databases | jq -r '.[] | [.uuid, .name, .image, .status] | @tsv'
sh scripts/coolify.sh GET /databases/<uuid>/backups | jq length      # 0: nothing is backed up
sh scripts/coolify.sh GET /applications/<uuid>/envs | jq -r '.[] | select(.is_preview | not) | [.key, .is_buildtime, .is_runtime] | @tsv'
```

Match on `git_repository`, not on the name. One repository may have several applications: a frontend and an API, or staging. Name them all to the user. Each variable is listed twice, once for previews; that is not a duplicate. Half of the settings sit under `.settings`, and `domains` reads back as `fqdn`: a `null` at the top level does not mean "not set".

## Settings

Change them with `PATCH /applications/<uuid>`; they take effect at the next deploy.

| Field | Right | Otherwise |
| --- | --- | --- |
| `is_auto_deploy_enabled` | `false`, though the default is `true` | with a webhook from GitLab to Coolify, every push goes live before its tests finish. Without one it does nothing today, until someone adds the webhook |
| `build_pack` | `dockerfile`; `dockercompose` only for services that must ship together | a generated build that nobody ran locally; Compose has downtime at every deploy |
| `ports_exposes` | the port the app listens on | 502 |
| `ports_mappings` | empty | bypasses the proxy, and stops the old version before the new one starts |
| `health_check_enabled` | `false` when the image has a `HEALTHCHECK` | the dashboard's check replaces the image's, and needs `curl` or `wget` inside |
| `is_consistent_container_name_enabled` | `false`; `true` for an app that must never run twice | `true`: a gap at each deploy, and a broken version takes the app down. `false`: some seconds of two versions |
| `include_source_commit_in_build` | `false`; `true` for a static site that bakes the commit in | the build cache is lost at every commit |
| `domains` | `https://…`; for Compose use `docker_compose_domains`: `[{"name": "<service>", "domain": "https://…"}]` | no certificate |
| `limits_memory` | about twice the most it uses, from `docker stats` on the local run or the application's **Metrics**; `0` is no limit | one leak takes down every app on the server; too low, and the app is killed under load |
| a secret's `is_buildtime` | `false` | the value can be read in the image |

**With a health check, a broken version never goes live**: the new container starts next to the old one, traffic moves when it is healthy, and otherwise it is removed. Compose, host ports, a fixed container name, and a custom `--ip` all switch that off. **The switch itself can still lose a few requests**, unless the app drains; see *Draining* in [app-contract.md](app-contract.md).

**Repair a build-time secret without its value**: the bulk call below changes only the fields it is sent, so `{"data":[{"key":"<NAME>","is_buildtime":false}]}` keeps the value. Take the names from the list; an unknown name creates an empty variable.

## Create

**Look before you create**: a second application for the same repo and branch is the usual mess after a half-finished run.

1. **Project** — `GET /projects`; else `POST /projects` with `{"name": "…"}`. It comes with a `production` environment.
2. **Server** — `GET /servers`. More than one → the user picks.
3. **Deploy key** — `GET /security/keys`. With several, take the one whose `fingerprint` equals the `fingerprint_sha256` of a deploy key in a GitLab project of the user's that already deploys here; an application does not say which key it uses. None → the user adds one under **Keys & Tokens → Private Keys**.
4. **Address** — before the first deploy, `nslookup` must give it the same IP as an application that already works here, or no certificate is issued. `GET /servers` may show an internal name instead of that IP.
5. **Application** — `POST /applications/private-deploy-key`, which returns its `uuid`:

```json
{
  "project_uuid": "…", "server_uuid": "…", "environment_name": "production", "private_key_uuid": "…",
  "name": "<repo name>", "git_repository": "git@<gitlab host>:<group>/<repo>.git", "git_branch": "<default branch>",
  "build_pack": "dockerfile", "dockerfile_location": "/Dockerfile", "ports_exposes": "<port>",
  "domains": "https://<address>", "is_auto_deploy_enabled": false, "health_check_enabled": false,
  "limits_memory": "512m", "instant_deploy": false
}
```

A monorepo adds `base_directory`. Compose drops `ports_exposes` and `domains`, and adds `docker_compose_location` and `docker_compose_domains`. **409 means that another application has this address**: ask for a different one, and never send `force_domain_override`.

6. **Storage** — `POST /applications/<uuid>/storages` with `{"type": "persistent", "name": "<app>-data", "mount_path": "/data"}`.
7. **Database** — below, before the variables.
8. **Variables** — plain settings with the bulk call, which adds and updates but never deletes:

```bash
printf '%s' '{"data":[{"key":"LOG_LEVEL","value":"info","is_literal":true,"is_buildtime":false}]}' \
  | sh scripts/coolify.sh PATCH /applications/<uuid>/envs/bulk -
```

Send `"is_buildtime": false` each time: the default is `true`, which can write the value into the image. Only what the build itself reads stays `true`. **Secrets come from the user**, in a file you do not open. Give them this line, with the full path of this skill's script, to run themselves (in Claude Code after `!`); it prints names only:

```bash
sh <skill directory>/scripts/push-env.sh <uuid> .env.production
```

9. **Read back** the application, its storages, and its variable names, and check them against the table above.

## Database

Create it in the same project and server, private, with a password nobody sees. Run it as one command, since a shell variable is gone in the next call:

```bash
pw="$(openssl rand -hex 24)"
db="$(printf '{"project_uuid":"%s","server_uuid":"%s","environment_name":"production","name":"%s","image":"postgres:18-alpine","postgres_user":"app","postgres_db":"app","postgres_password":"%s","is_public":false,"instant_deploy":true}' \
  <project> <server> <app>-db "$pw" | sh scripts/coolify.sh POST /databases/postgresql - | jq -r .uuid | tr -d '\r')"
printf '{"data":[{"key":"DATABASE_URL","value":"postgres://app:%s@%s:5432/app","is_literal":true,"is_buildtime":false}]}' "$pw" "$db" \
  | sh scripts/coolify.sh PATCH /applications/<uuid>/envs/bulk - > /dev/null && echo "database $db"
```

The database's UUID is its host name on the server's network. Use the major version the project is tested with, and the URL scheme its driver wants. A Compose app is on a network of its own: set `"connect_to_docker_network": true` on the application to reach the database. **A new database has no backup.** Say so in the report; the user picks where backups go.

## Roll back

It starts an image that is still on the server, without a build.

1. `GET /applications/<uuid>/rollback-images` lists what is still there. **It also lists versions that never went live**, a build that failed its health check among them, so take only a commit whose deployment is `finished` in `GET /deployments/applications/<uuid>?take=20`. No such image left → revert in the repo and release normally.
2. `POST /applications/<uuid>/rollback` with `{"commit": "<tag from that list>"}`.
3. Follow it with `GET /deployments/<deployment uuid>` until `finished`, then check that the live address names the older commit. The old image runs with today's variables and settings, not with those it had.

## Traps

| Trap | Consequence |
| --- | --- |
| Coolify builds the branch's head; it takes no commit | a push during the pipeline would go live untested, so `deploy.sh` compares the two first |
| `POST /deploy` answers 200 even when some of several applications did not start | count the `deployment_uuid`s, as `deploy.sh` does |
| A value in `custom_docker_run_options` is cut at its first dash | `--cap-drop=ALL` works; `--security-opt no-new-privileges` does not |
| The proxy gives a request 60 s to arrive | slow, large uploads fail; the limit is the server's, so tell the user |
| A Compose service sees only the variables its `environment` names | a value set in Coolify does nothing |
| `container_name` or `ports` in a Compose file | clashes with another app on the same server |

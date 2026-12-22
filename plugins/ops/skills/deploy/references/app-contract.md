# App contract

What an app must do before a platform can deploy it safely. **Change only the rows that fail.**

| Row | Check | Without it |
| --- | --- | --- |
| **Names its commit** | the health endpoint's reply contains the full `SOURCE_COMMIT` | an old version answers 200 and the deploy looks done |
| **Honest readiness** | that endpoint returns 2xx only once the app can serve; it fails while its own database does not answer, and never asks a third party's API | traffic reaches an app that is still starting, or someone else's outage blocks every deploy |
| **Health check in the image** | `HEALTHCHECK` calls the endpoint with something the final image has; slim images have no `curl` or `wget`, so use the runtime | Coolify swaps versions as soon as the process exists |
| **Reachable** | listens on `0.0.0.0` and one known port | healthy inside the container, 502 outside |
| **Reproducible build** | installs from the lockfile and fails when it is stale; every base image has a version tag | today's build differs from the one that was tested |
| **Small, unprivileged image** | build tools stay in an earlier stage; `USER` is not root | a hole in the app is root in the container |
| **Clean context** | `.dockerignore` leaves out `.env*`, `.git`, dependencies, build output | a secret in an image layer, readable with `docker history` |
| **Settings from the environment** | a missing required variable stops the start and is named; `.env.example` lists every name | it starts, then fails on the first request |
| **No secret at build** | the build needs none, and Coolify marks none as build-time | the secret stays in the image |
| **Stops cleanly** | the server is process 1 (exec-form `CMD`, or `exec` in a shell) and exits on `SIGTERM` within 30 s, Coolify's default; longer needs `stop_grace_period` | it is killed with requests in flight |
| **State outside the container** | a database, or a volume on a directory the image creates and gives to the app's user | every deploy loses the data, or the app cannot write it |
| **Migrations fit two versions** | they run before serving, and the previous version still works on the new schema | errors while both run, and no way back |
| **Tolerates overlap** | no queue, scheduler, session, or lock lives only in memory | jobs run twice or vanish at each deploy |
| **Someone chose who may open it** | a login, a shared password, or the user's word that it is public; the health endpoint stays open, as the deploy job reads it | strangers read its data or spend its API budget |
| **Behind a proxy** | trusts `X-Forwarded-*`; needs no host port | wrong client addresses, redirects to `http` |

**Not a finding:** a single-stage image with no build tools in it; a base image pinned by tag and not by digest; SQLite on a volume with one server; one health endpoint for both liveness and readiness; no Compose file; no draining, in an app whose callers can try again; an app that starts without an optional setting on purpose and says so when it is needed.

## Naming the commit

Coolify sets `SOURCE_COMMIT` in the running container of every app it builds from git, so read that variable at run time. It needs no setting on the server and does not break the build cache.

| App | How |
| --- | --- |
| Web service | add the variable to the health reply, under any key |
| Compose | also pass it on, per service: `SOURCE_COMMIT: ${SOURCE_COMMIT:-}` under `environment` |
| API and web pages in one repo | one image: an early stage builds the pages, the API serves them and names the commit. One address, no CORS |
| Static site | nothing runs, so bake it in: near the end of the Dockerfile `ARG SOURCE_COMMIT`, then write it to a file such as `version.txt`; set `include_source_commit_in_build` on the application |
| Worker with no address | nothing to ask; the deploy job relies on Coolify's status, so its token needs `read` |

The hash gives nothing away, even for a private repo. Return the hash alone, not the branch or the message.

## Draining, when no request may be lost

Even with a clean stop, each release drops the few requests that arrive while the proxy still knows the old container: a 502 or a hang, for a second or so. Pages and most clients retry; a webhook, a phone call, or a payment may not. For those, on `SIGTERM`:

1. The health endpoint starts to return 503, so Docker marks the container unhealthy and the proxy stops using it.
2. Everything else is still answered, for longer than the `HEALTHCHECK`'s interval times its retries: 20 s for 5 s × 3.
3. Then the server stops. All of it must fit in the grace period, 30 s by default.

Each release takes that much longer. It has no use where the old version is stopped first. Prove it: send requests in a loop during a release and count the failures.

## Values a browser sees

Frontend build variables (`VITE_*`, `NEXT_PUBLIC_*`) end up in the page. They are public, and they are fixed at build: changing one takes a rebuild, and Coolify must have it as a build-time variable. A secret with such a name is already leaked. Prefer a relative API path, which needs none.

## Secrets that are files

Read them from a variable when the app can. Otherwise the user adds the file in Coolify, under the application's **Persistent Storage**, at the path the app reads. It never goes into the repo or the image.

## Prove it locally

Fill in the port and path; give stand-in values for required variables, never real ones.

```bash
docker build -t deploy-check .
docker run -d --name deploy-check -e SOURCE_COMMIT="$(git rev-parse HEAD)" -e <NAME>=<stand-in> -p 127.0.0.1:18080:<port> deploy-check
docker inspect -f '{{.State.Health.Status}}' deploy-check      # repeat until healthy
curl -fsS http://127.0.0.1:18080/<health>                      # contains the commit
docker stop deploy-check
docker inspect -f '{{.State.ExitCode}}' deploy-check           # 137: it ignored SIGTERM and was killed
docker history --no-trunc deploy-check                         # no secret in any layer
docker rm deploy-check && docker rmi deploy-check
```

An app that needs its database gets a throwaway one on the same Docker network. Remove what you started, whether it passed or not.

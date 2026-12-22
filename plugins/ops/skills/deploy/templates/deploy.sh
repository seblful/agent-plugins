#!/bin/sh
# Asks Coolify to deploy this commit, then waits for proof that it is live.
# Version 1 of the ops:deploy skill's template: set variables, do not edit it.
#
#   COOLIFY_URL     where Coolify answers
#   COOLIFY_TOKEN   an API token with deploy; with read too, a failed build fails this job
#                   at once instead of at the timeout
#   COOLIFY_APPS    application UUIDs, comma-separated
#   HEALTH_URLS     URLs whose reply contains the full commit, comma-separated. Empty only
#                   for an app with no address, and only when the token has read
#
# GitLab sets CI_COMMIT_SHA and CI_DEFAULT_BRANCH. Optional, in seconds: DEPLOY_TIMEOUT,
# DEPLOY_PROOF_WAIT (from Coolify finishing to the URLs naming the commit), DEPLOY_INTERVAL.
#
# POSIX sh with git and curl, because it runs in whatever image the job has.
set -eu

: "${COOLIFY_URL:?COOLIFY_URL is required (where Coolify answers)}"
: "${COOLIFY_TOKEN:?COOLIFY_TOKEN is required; a protected variable reaches protected branches only}"
: "${COOLIFY_APPS:?COOLIFY_APPS is required (application UUIDs, comma-separated)}"
: "${CI_COMMIT_SHA:?CI_COMMIT_SHA is required (the commit to deploy)}"
HEALTH_URLS="${HEALTH_URLS:-}"
BRANCH="${DEPLOY_BRANCH:-${CI_DEFAULT_BRANCH:?CI_DEFAULT_BRANCH or DEPLOY_BRANCH is required}}"
REMOTE="${DEPLOY_REMOTE:-origin}"
TIMEOUT="${DEPLOY_TIMEOUT:-1200}"
PROOF_WAIT="${DEPLOY_PROOF_WAIT:-180}"
INTERVAL="${DEPLOY_INTERVAL:-10}"

nl='
'

fail() {
  printf 'FAIL: %s\n' "$@" >&2
  exit 1
}

split() {
  printf '%s' "$1" | tr ',' ' '
}

# Prints the reply's body, then its status code on a line of its own. The token goes in
# on stdin, so it is in no argument and no log line.
api() {
  method="$1"
  path="$2"
  shift 2
  printf 'header = "Authorization: Bearer %s"\n' "$COOLIFY_TOKEN" \
    | curl --config - --silent --show-error --max-time 30 --request "$method" \
      --header 'Accept: application/json' --write-out '\n%{http_code}' "$@" \
      "${COOLIFY_URL%/}/api/v1$path"
}

# The first string under a key. Coolify's replies have no space after the colon.
field() {
  printf '%s' "$2" | grep -o "\"$1\":\"[^\"]*\"" | head -n 1 | cut -d '"' -f 4
}

# Before anything is deployed: does the token work, and may it read deployments?
can_read=yes
for app in $(split "$COOLIFY_APPS"); do
  reply="$(api GET "/deployments/applications/$app?take=1" --retry 3)" \
    || fail "could not reach Coolify at $COOLIFY_URL"
  case "${reply##*"$nl"}" in
    200) ;;
    401) fail "Coolify rejected COOLIFY_TOKEN: it is wrong or expired, or its owner left the team" ;;
    403) can_read=no ;;
    404) fail "Coolify has no application $app that this token can see" ;;
    *) fail "Coolify answered HTTP ${reply##*"$nl"} about application $app" ;;
  esac
done
if [ "$can_read" = no ] && [ -z "$HEALTH_URLS" ]; then
  fail "nothing could prove this deploy: set HEALTH_URLS, or give COOLIFY_TOKEN read"
fi

# Coolify builds the head of its branch, not a commit it is given, so a push that landed
# while this pipeline ran would go live untested.
head="$(git ls-remote "$REMOTE" "refs/heads/$BRANCH" | cut -f 1)"
if [ "$head" != "$CI_COMMIT_SHA" ]; then
  fail "$BRANCH is at ${head:-no commit}, not $CI_COMMIT_SHA: deploy from the newer pipeline"
fi

# Sent again only when it never left: a host that did not resolve (6) or refused the
# connection (7). After a timeout, Coolify may have queued the deploy already.
echo "==> asking Coolify to deploy $CI_COMMIT_SHA"
tries=0
while :; do
  status=0
  reply="$(api POST /deploy --header 'Content-Type: application/json' \
    --data "{\"uuid\":\"$COOLIFY_APPS\",\"force\":false}")" || status=$?
  tries=$((tries + 1))
  case "$status" in
    0) break ;;
    6 | 7) [ "$tries" -lt 3 ] || fail "could not reach Coolify at $COOLIFY_URL" ;;
    *) fail "no answer from Coolify (curl exit $status): it may have queued the deploy, so look there first" ;;
  esac
  sleep "$INTERVAL"
done
body="${reply%"$nl"*}"
case "${reply##*"$nl"}" in
  200) ;;
  403) fail "COOLIFY_TOKEN lacks the deploy permission, or this runner's address is not allowed" ;;
  429) fail "Coolify's deployment queue is full: run this job again later" ;;
  *) fail "Coolify answered HTTP ${reply##*"$nl"} to the deploy: $body" ;;
esac

# An application that did not start has no deployment_uuid in the reply, and no error status.
deployments="$(printf '%s' "$body" | grep -o '"deployment_uuid":"[^"]*"' | cut -d '"' -f 4 || true)"
asked=$(($(split "$COOLIFY_APPS" | wc -w)))
started=$(($(printf '%s' "$deployments" | wc -w)))
if [ "$started" -ne "$asked" ]; then
  fail "Coolify started $started of $asked deployments: $body"
fi

# Prints the URLs that do not name the commit yet.
unproven() {
  for url in $(split "$HEALTH_URLS"); do
    case "$(curl --fail --silent --max-time 10 "$url" 2>/dev/null || true)" in
      *"$CI_COMMIT_SHA"*) ;;
      *) printf '%s ' "$url" ;;
    esac
  done
}

begin="$(date +%s)"
finished=""
pending="$deployments"
while :; do
  if [ "$can_read" = yes ] && [ -n "$pending" ]; then
    waiting=""
    for deployment in $pending; do
      reply="$(api GET "/deployments/$deployment" 2>/dev/null || true)"
      case "$(field status "$reply" || true)" in
        finished) echo "deployment $deployment finished" ;;
        failed | cancelled-by-user | skipped)
          log="$(field deployment_url "$reply" | sed 's/\\//g')"
          fail "deployment $deployment ended as $(field status "$reply")" \
            "its log says why: ${COOLIFY_URL%/}$log"
          ;;
        *) waiting="$waiting $deployment" ;; # queued, building, or no answer this time
      esac
    done
    pending="$waiting"
    [ -n "$pending" ] || finished="$(date +%s)"
  fi

  missing="$(unproven)"
  if [ -z "$missing" ] && { [ "$can_read" = no ] || [ -z "$pending" ]; }; then
    break
  fi
  now="$(date +%s)"
  if [ -n "$finished" ] && [ $((now - finished)) -ge "$PROOF_WAIT" ]; then
    fail "Coolify finished, but $PROOF_WAIT s later the new commit is not in the reply of: $missing" \
      "open one: either it is not the new version, or it does not return SOURCE_COMMIT"
  fi
  if [ $((now - begin)) -ge "$TIMEOUT" ]; then
    fail "not proven live after $TIMEOUT s; still waiting for: ${missing:-Coolify to finish}" \
      "the application's deployments in Coolify say how far it got"
  fi
  sleep "$INTERVAL"
done

echo "deployed and proven: $CI_COMMIT_SHA is live"

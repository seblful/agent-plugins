#!/bin/sh
# Calls the Coolify API and prints the reply.
#
#   sh coolify.sh GET /version
#   sh coolify.sh POST /projects body.json      # "-" reads the body from stdin
#
# COOLIFY_URL and COOLIFY_TOKEN come from the environment. The token and the body reach
# curl on its stdin, so neither shows in a process list, and secret values in the reply
# are masked, so none reaches a transcript. An HTTP error is printed, then exits 1.
set -eu
export LC_ALL=C

if [ $# -lt 2 ] || [ $# -gt 3 ]; then
  echo "usage: sh coolify.sh METHOD /path [body.json | -]" >&2
  exit 2
fi
: "${COOLIFY_URL:?COOLIFY_URL is required (where Coolify answers)}"
: "${COOLIFY_TOKEN:?COOLIFY_TOKEN is required (a Coolify API token)}"

nl='
'
body=""
if [ $# -eq 3 ]; then
  # Escaped for a quoted string in curl's config; JSON needs none of its line breaks.
  body="$(cat -- "$3" | tr -d '\r\n' | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g')"
fi

config() {
  printf 'header = "Authorization: Bearer %s"\n' "$COOLIFY_TOKEN"
  if [ -n "$body" ]; then
    printf 'header = "Content-Type: application/json"\n'
    printf 'data-raw = "%s"\n' "$body"
  fi
}

mask() {
  sed -E 's/"([a-z_]*(value|password|secret|private_key|token|db_url)[a-z_]*)":"([^"\\]|\\.)*"/"\1":"***"/g'
}

reply="$(config | curl --config - --silent --show-error --max-time 60 --request "$1" \
  --header 'Accept: application/json' --write-out '\n%{http_code}' \
  "${COOLIFY_URL%/}/api/v1$2")" || {
  echo "FAIL: no answer from Coolify at $COOLIFY_URL" >&2
  exit 1
}
code="${reply##*"$nl"}"
printf '%s\n' "${reply%"$nl"*}" | mask
if [ "$code" -ge 400 ]; then
  echo "FAIL: HTTP $code for $1 $2" >&2
  exit 1
fi

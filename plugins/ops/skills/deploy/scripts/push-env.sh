#!/bin/sh
# Sends a dotenv file to a Coolify application as runtime-only variables.
#
#   sh push-env.sh APP_UUID .env.production
#
# Run it yourself: it prints names, never values. It adds and updates, never deletes. An
# empty value is skipped, and every value is sent as it is written, escapes included.
set -eu

if [ $# -ne 2 ]; then
  echo "usage: sh push-env.sh APP_UUID FILE" >&2
  exit 2
fi
app="$1"
file="$2"

cr="$(printf '\r')"
tab="$(printf '\t')"
number=0
items=""
sent=""
skipped=""

refuse() {
  echo "FAIL: $file line $number: $1. Nothing was sent." >&2
  exit 1
}

while IFS= read -r line || [ -n "$line" ]; do
  number=$((number + 1))
  line="${line%"$cr"}"
  line="${line#"${line%%[![:space:]]*}"}"
  case "$line" in
    '' | '#'*) continue ;;
    'export '*) line="${line#export }" ;;
  esac
  key="${line%%=*}"
  case "$line" in *=*) ;; *) refuse "not KEY=VALUE" ;; esac
  case "$key" in '' | [0-9]* | *[!A-Za-z0-9_]*) refuse "not a variable name before =" ;; esac
  value="${line#*=}"
  case "$value" in
    \"*\") value="${value#\"}" && value="${value%\"}" ;;
    \'*\') value="${value#\'}" && value="${value%\'}" ;;
    \"* | \'*) refuse "$key opens a quote it does not close; set a multiline value in the dashboard" ;;
    *' #'*) refuse "$key has ' #' in it; quote the value, or drop the comment" ;;
    *) value="${value%"${value##*[![:space:]]}"}" ;;
  esac
  if [ -z "$value" ]; then
    skipped="$skipped $key"
    continue
  fi
  escaped="$(printf '%s' "$value" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e "s/$tab/\\\\t/g")"
  items="$items,{\"key\":\"$key\",\"value\":\"$escaped\",\"is_literal\":true,\"is_runtime\":true,\"is_buildtime\":false}"
  sent="$sent $key"
done < "$file"

if [ -z "$items" ]; then
  echo "FAIL: $file sets no value" >&2
  exit 1
fi
printf '{"data":[%s]}' "${items#,}" \
  | sh "$(dirname "$0")/coolify.sh" PATCH "/applications/$app/envs/bulk" - > /dev/null
echo "sent:$sent"
if [ -n "$skipped" ]; then
  echo "skipped, empty in $file:$skipped"
fi

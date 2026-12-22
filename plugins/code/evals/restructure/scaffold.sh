#!/usr/bin/env bash
# Puts the shop repository in the run's empty working directory.
set -euo pipefail
cp -R "$(dirname "${BASH_SOURCE[0]}")/fixture/." .

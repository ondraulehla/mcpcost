#!/usr/bin/env bash
# Runs the eval suite of the mcpcost plugin.
# The suite is in evals/plugin-mcpcost, not in the plugin folder: the Claude directory
# reads each file of the plugin folder, and it refused the version that had the suite there.
# `claude plugin eval` reads the suite only from below the plugin and refuses a link,
# so this script puts a copy there for the run. Git does not keep the copy.
set -euo pipefail
cd "$(dirname "$0")/.."
suite=evals/plugin-mcpcost
copy=plugins/mcpcost/evals
out="$suite/results/$(date -u +%Y%m%dT%H%M%SZ)"
rm -rf "$copy"
mkdir -p "$copy" "$out"
trap 'rm -rf "$copy"' EXIT
for entry in "$suite"/*; do
  [ "$(basename "$entry")" = results ] || cp -R "$entry" "$copy/"
done
claude plugin eval plugins/mcpcost --no-publish --runs "${RUNS:-1}" --model "${MODEL:-sonnet}" \
  --max-cost-usd "${MAX_COST_USD:-6}" --output-dir "$out" --report "$out/report.html" "$@"

#!/usr/bin/env bash
# Explicitly billable smoke test. Keep user projects, recipes and tickets out of this run.
set -euo pipefail
if [[ "$#" != 2 || "$1" != "--real" || ! "$2" =~ ^(express|tests)$ ]]; then
  echo "Usage: scripts/smoke-real.sh --real express|tests" >&2
  exit 2
fi
command -v claude-relais >/dev/null
command -v jq >/dev/null
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
config="${RELAIS_HOME:-${XDG_STATE_HOME:-$HOME/.local/state}/claude-relais}/machine.json"
mkdir "$work/state" "$work/synthetic"
if [[ -f "$config" ]]; then cp "$config" "$work/state/machine.json"; fi
export RELAIS_HOME="$work/state" RELAIS_PROFILE=local
cd "$work/synthetic"
git init -q -b main
mkdir tests
printf 'module.exports = (list) => list[0] || null\n' > first.cjs
cat > tests/fallback.test.cjs <<'TEST'
const assert = require('node:assert/strict')
const first = require('../first.cjs')
assert.equal(first([]), null)
assert.equal(first([1]), 1)
TEST
git add .
git -c user.email=smoke@localhost -c user.name=Smoke -c core.hooksPath=/dev/null -c commit.gpgsign=false commit -qm Initial
initial=$(git rev-parse main)
claude-relais init --project smoke --model claude-opus-5-5 --timeout 60 --turns 16 --budget 0.55 \
  --check 'node --test tests/*.test.cjs' --sensitive security --auto-land \
  --regression "node -e 'const f=require(\"./first.cjs\"),a=require(\"node:assert/strict\");a.equal(f([false]),false);a.equal(f([0]),0);a.equal(f([\"\"]),\"\");a.equal(f([undefined]),null);a.equal(f([]),null)'" >/dev/null
title="Preserve falsy values in the first item"
args=(--criteria "Return the first item including false, an empty string or zero. If the list is empty or the first item is null or undefined, return null." --scope first.cjs --json)
if [[ "$2" == tests ]]; then
  job=(ticket "$title" "${args[@]}" --scope tests/fallback.test.cjs --proof tests --start)
else
  job=(quick "$title" "${args[@]}")
fi
echo "An open agent asks once whether you trust this new repository. Answer in its terminal." >&2
status=0
claude-relais "${job[@]}" > "$work/result.json" || status=$?
claude-relais status --all --json | jq -ce '.tickets[0]|{state,proof,usage,gates:.evidence.gates,red:(.evidence.red!=null),reason:.point.kind}'
test "$status" = 0
test "$(git rev-parse main)" = "$initial"
test -z "$(git status --porcelain)"
jq -e '.state=="delivered" and (.evidence.gates|contains(["check","regression"])) and (.proof!="tests" or .evidence.red!=null)' "$work/result.json" >/dev/null
test "$(git rev-parse relais/smoke/integration)" = "$(jq -r '.evidence.sha' "$work/result.json")"

#!/usr/bin/env bash
set -euo pipefail
trap 'exit 2' ERR
cd "$(dirname "$0")/../.."
mode=${1:-compare}
if [[ "$mode" != smoke && ( "$mode" != compare || ${GITHUB_ACTIONS:-} != true || ${RUNNER_OS:-} != Linux ) ]]; then
  echo 'Use smoke locally. Comparison runs only on Linux Actions.' >&2
  exit 2
fi
unset ZDOTDIR HISTFILE
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export HOME="$work" USERPROFILE="$work"
nice -n 15 node -e 'const os = require("node:os"); if (os.homedir() !== process.env.HOME || os.homedir() === os.userInfo().homedir) process.exit(2)'
if [[ "$mode" == compare ]]; then
  out="$PWD/artifacts/branch-move-order"
  mkdir -p artifacts
  mkdir "$out"
else
  out=$(mktemp -d)
fi
echo "Home172/12 $mode $out"
git rev-parse HEAD | tee "$out/head.txt"
scripts="$PWD/scripts/branch-move-order"
# A raw node exit of 1 can also mean a load error. Accept a verdict only
# after the stage has finished, recorded it and written the complete log.
run_stage() {
  local stage=$1
  shift
  local -a statuses=(0 0)
  if ! nice -n 15 node "$@" 2>&1 | tee "$out/$stage.log"; then
    statuses=("${PIPESTATUS[@]}")
  fi
  if [[ ${statuses[1]} != 0 || ! -f "$out/$stage.status" || $(cat "$out/$stage.status") != "${statuses[0]}" ]]; then
    echo "VERIFIER $stage incomplete" >&2
    return 2
  fi
  return "${statuses[0]}"
}
actual=0
run_stage replay "$scripts/check.mjs" "$out" || actual=$?

install_checker() (
  set -eu
  cd "$work" || exit 2
  cp "$scripts/checker.lock" package-lock.json || exit 2
  nice -n 15 node -e '
    const { packages } = require("./package-lock.json");
    const assert = require("node:assert/strict");
    assert.equal(packages["node_modules/tla"].version, "0.0.24");
    for (const [key, pkg] of Object.entries(packages)) {
      if (key) assert.match(pkg.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
    }
    require("node:fs").writeFileSync("package.json", JSON.stringify(packages[""]));
  ' || exit 2
  nice -n 15 npm ci --ignore-scripts --no-audit --no-fund || exit 2
)
install_reference() (
  cd "$work" || exit 2
  curl -fsSL --retry 2 -o tla2tools.jar https://github.com/tlaplus/tlaplus/releases/download/v1.8.0/tla2tools.jar || exit 2
  echo 'b6cd3c359d6b9f5ee8af6699fb8e0e87606cbbff644954fbe79fd8f4b68da6f7  tla2tools.jar' | sha256sum -c - || exit 2
)
model=0
if install_checker; then
  if [[ "$mode" == compare ]] && ! install_reference; then
    echo 'TLC unavailable or failed checksum. Comparison incomplete.' >&2
    model=2
    run_stage model "$scripts/model.mjs" "$work" "$out" smoke || model=2
  else
    run_stage model "$scripts/model.mjs" "$work" "$out" "$mode" || model=$?
  fi
else
  model=2
fi
echo "replay=$actual model=$model mode=$mode" | tee "$out/status.txt"
if [[ $actual -gt 1 || $model -gt 1 ]]; then exit 2; fi
if [[ $actual != 0 || $model != 0 ]]; then exit 1; fi

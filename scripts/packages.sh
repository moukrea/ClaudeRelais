#!/usr/bin/env bash
# Installs the system packages a workflow needs, named on the command line.
# The mirror beside the runners sends them in two seconds, or takes longer than
# the whole job. Past two minutes, the main archive takes over.
set -euo pipefail
fetch() { sudo timeout -k 10 "$1" sh -c 'apt-get update && apt-get install -y --download-only "$@"' fetch "${@:2}"; }
fetch 120 "$@" || {
  echo "::warning::The package mirror stalls: trying the main archive."
  for list in /etc/apt/apt-mirrors.txt /etc/apt/sources.list; do
    [ ! -f "$list" ] || sudo sed -i 's#//azure\.archive\.#//archive.#' "$list"
  done
  fetch 600 "$@"
}
sudo apt-get install -y "$@"

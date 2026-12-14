#!/usr/bin/env bash
set -euo pipefail
project="$(cd -- "$(dirname -- "$0")" && pwd -P)"
bin_dir="${RELAIS_BIN_DIR:-$HOME/.local/bin}"
target="$bin_dir/claude-relais"
source_file="$project/bin/claude-relais.mjs"
if [[ "${1:-}" == '--uninstall' ]]; then
  if [[ -L "$target" && "$(readlink "$target")" == "$source_file" ]]; then
    rm -- "$target"
    printf 'Commande retirée. Les profils, worktrees et bases ont été conservés.\n'
  else
    printf 'Aucun lien de cette installation à retirer.\n'
  fi
  exit 0
fi
if [[ -e "$target" || -L "$target" ]]; then
  if [[ ! -L "$target" || "$(readlink "$target")" != "$source_file" ]]; then
    printf 'Le chemin %s est déjà utilisé. Choisir RELAIS_BIN_DIR.\n' "$target" >&2
    exit 1
  fi
fi
case "${1:-}" in
  ''|--no-setup|--standard|--dedicated) ;;
  *) printf 'Usage · ./install.sh [--standard | --dedicated | --no-setup | --uninstall]\n' >&2; exit 1 ;;
esac
cd "$project"
node -e 'const [major,minor]=process.versions.node.split(".").map(Number);if(major<22||(major===22&&minor<19)){console.error("Node 22.19 ou supérieur requis");process.exit(1)}'
npm ci --include=dev --no-fund --no-audit
mkdir -p "$bin_dir"
if [[ ! -L "$target" ]]; then ln -s "$source_file" "$target"; fi
printf '\nClaude Relais installé dans %s\n' "$target"
case "${1:-}" in
  --dedicated) "$target" setup --dedicated ;;
  --standard) "$target" setup --standard ;;
  --no-setup) ;;
  *) if [[ -t 0 ]]; then
       printf 'Activer le mode sans permissions pour ce poste dédié ? [o/N] '
       read -r choice
       if [[ "$choice" =~ ^[oOyY]$ ]]; then "$target" setup --dedicated; fi
     fi ;;
esac
if ! command -v claude-relais >/dev/null; then printf 'Ajouter ce dossier au PATH · %s\n' "$bin_dir"; fi
"$target" --version
printf 'Vérifier le poste avec claude-relais doctor. Ouvrir la démo avec claude-relais demo --open.\n'

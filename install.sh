#!/usr/bin/env bash
set -euo pipefail
locale_name="${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}"
case "${RELAIS_LANG:-system}" in
  en|fr) locale_name="$RELAIS_LANG" ;;
esac
relais_message() {
  local line="$1"
  case "${locale_name,,}" in fr|fr.*|fr_*|fr-*|fr@*) line="$2" ;; esac
  shift 2
  printf "$line" "$@"
}
project="$(cd -- "$(dirname -- "$0")" && pwd -P)"
bin_dir="${RELAIS_BIN_DIR:-$HOME/.local/bin}"
target="$bin_dir/claude-relais"
source_file="$project/bin/claude-relais.mjs"
if [[ "${1:-}" == '--uninstall' ]]; then
  if [[ -L "$target" && "$(readlink "$target")" == "$source_file" ]]; then
    rm -- "$target"
    relais_message 'Command removed. Profiles, worktrees and databases have been preserved.\n' 'Commande retirée. Les profils, worktrees et bases ont été conservés.\n'
  else
    relais_message 'This installation has no command link to remove.\n' 'Aucun lien de cette installation à retirer.\n'
  fi
  exit 0
fi
if [[ -e "$target" || -L "$target" ]]; then
  if [[ ! -L "$target" || "$(readlink "$target")" != "$source_file" ]]; then
    relais_message 'Path %s is already in use. Set RELAIS_BIN_DIR.\n' 'Le chemin %s est déjà utilisé. Choisir RELAIS_BIN_DIR.\n' "$target" >&2
    exit 1
  fi
fi
case "${1:-}" in
  ''|--no-setup|--standard|--dedicated) ;;
  *) printf 'Usage · ./install.sh [--standard | --dedicated | --no-setup | --uninstall]\n' >&2; exit 1 ;;
esac
cd "$project"
node -e 'const [major,minor]=process.versions.node.split(".").map(Number);if(major<22||(major===22&&minor<19)){process.exit(1)}' || {
  relais_message 'Node 22.19 or later is required.\n' 'Node 22.19 ou supérieur requis.\n' >&2
  exit 1
}
npm ci --include=dev --no-fund --no-audit
mkdir -p "$bin_dir"
if [[ ! -L "$target" ]]; then ln -s "$source_file" "$target"; fi
relais_message '\nClaude Relais installed in %s\n' '\nClaude Relais installé dans %s\n' "$target"
case "${1:-}" in
  --dedicated) "$target" setup --dedicated ;;
  --standard) "$target" setup --standard ;;
  --no-setup) ;;
  *) if [[ -t 0 ]]; then
       relais_message 'Bypass permissions on this dedicated machine? [y/N] ' 'Activer le mode sans permissions pour ce poste dédié ? [o/N] '
       read -r choice
       if [[ "$choice" =~ ^[oOyY]$ ]]; then "$target" setup --dedicated; fi
     fi ;;
esac
if ! command -v claude-relais >/dev/null; then relais_message 'Add this folder to your PATH · %s\n' 'Ajouter ce dossier au PATH · %s\n' "$bin_dir"; fi
"$target" --version
relais_message 'Check your setup with claude-relais doctor. Try claude-relais demo --open.\n' 'Vérifier le poste avec claude-relais doctor. Ouvrir la démo avec claude-relais demo --open.\n'

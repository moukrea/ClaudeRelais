#!/usr/bin/env bash
# Install or update a native release without changing the user’s Claude configuration.
#   curl -fsSL https://github.com/moukrea/ClaudeRelais/releases/latest/download/install.sh | bash
# Options follow `bash -s --`, for example `| bash -s -- --uninstall`.
if [ -z "${BASH_VERSION:-}" ]; then
  echo 'Claude Relais · this installer needs bash. Pipe it to bash instead of sh.' >&2
  exit 1
fi
set -euo pipefail
umask 077
version=0.2.3
repo=moukrea/ClaudeRelais
latest="https://github.com/$repo/releases/latest/download/install.sh"
locale_name="${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}"
case "${RELAIS_LANG:-system}" in
  en|fr) locale_name="$RELAIS_LANG" ;;
esac
relais_message() {
  local line="$1"
  case "${locale_name,,}" in fr|fr.*|fr_*|fr-*|fr@*) line="$2" ;; esac
  shift 2
  # The format is always one of the two literal strings above the arguments.
  # shellcheck disable=SC2059
  printf "$line" "$@"
}
relais_abort() {
  relais_message "$@" >&2
  exit 1
}
relais_usage() {
  echo "Usage · curl -fsSL $latest | bash"
  echo "        curl -fsSL $latest | bash -s -- [--standard | --dedicated | --no-setup | --uninstall]"
  echo '        ./install.sh [--standard | --dedicated | --no-setup] [--from-source | --release-dir DIR]'
  echo '        ./install.sh --uninstall'
}
# Piped from curl there is no script file: the current folder stands in and
# is only used to recognise a link left by an old checkout.
source_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]:-.}")" && pwd -P)"
bin_dir="${RELAIS_BIN_DIR:-$HOME/.local/bin}"
mode=
source_type=download
while (($#)); do
  case "$1" in
    --standard|--dedicated|--no-setup|--uninstall)
      [[ ! $mode ]] || { relais_usage >&2; exit 1; }
      mode=$1 ;;
    --from-source)
      [[ $source_type == download ]] || { relais_usage >&2; exit 1; }
      source_type=source ;;
    --release-dir)
      [[ $source_type == download && $# -ge 2 ]] || { relais_usage >&2; exit 1; }
      source_type=files
      shift
      release_dir="$(cd -- "$1" && pwd -P)" ;;
    --help|-h) relais_usage; exit 0 ;;
    *) relais_usage >&2; exit 1 ;;
  esac
  shift
done
mkdir -p -- "$bin_dir"
bin_dir="$(cd -- "$bin_dir" && pwd -P)"
target="$bin_dir/claude-relais"
managed="$bin_dir/.claude-relais"
legacy="$source_dir/bin/claude-relais.mjs"
prior="$(readlink -- "$target" || true)"
owned=false
if [[ -L $target && ( $prior == "$legacy" || $prior == "$managed/"*/claude-relais ) ]]; then
  owned=true
fi
# The window, claude-relais-app, is a second link into the same build folder.
# It is added to the applications menu when WebKitGTK 4.1 is there to run it.
app_asset="claude-relais-app-linux-$(uname -m)"
app_target="$bin_dir/claude-relais-app"
app_owned=false
if [[ -L $app_target && $(readlink -- "$app_target") == "$managed/"*/claude-relais-app ]]; then
  app_owned=true
fi
if [[ $mode == --uninstall ]]; then
  if $app_owned; then
    # Only the window knows where it put its launcher and icons.
    "$app_target" --unregister 2>/dev/null || true
    rm -- "$app_target"
  fi
  if $owned; then
    rm -- "$target"
    if [[ $prior == "$managed/"*/claude-relais && ! -L $managed ]]; then
      # Keep older builds while existing sessions can still call their hooks.
      folder=${prior%/*}
      if [[ ${folder%/*} == "$managed" && ! -L $folder && ${folder##*/} =~ ^[0-9a-f]{64}$ ]]; then
        rm -f -- "$prior" "$folder/claude-relais-app" "$folder/LICENSE" "$folder/THIRD_PARTY_NOTICES.txt"
        rmdir -- "$folder" "$managed" 2>/dev/null || true
      fi
    fi
    relais_message 'Command removed. Profiles, worktrees and databases have been preserved.\n' 'Commande retirée. Les profils, worktrees et bases ont été conservés.\n'
  else
    relais_message 'This installation has no command link to remove.\n' 'Aucun lien de cette installation à retirer.\n'
  fi
  exit 0
fi
if [[ -e $target || -L $target ]] && ! $owned; then
  relais_abort 'Path %s is already in use. Set RELAIS_BIN_DIR.\n' 'Le chemin %s est déjà utilisé. Choisir RELAIS_BIN_DIR.\n' "$target"
fi
[[ ! -L $managed ]] || relais_abort 'Unexpected symlink in %s\n' 'Lien inattendu dans %s\n' "$managed"
mkdir -p -- "$managed"
stage="$(mktemp -d "$managed/.install.XXXXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
asset="claude-relais-linux-$(uname -m)"
if [[ $source_type == source ]]; then
  [[ -f $source_dir/Cargo.toml && -f $source_dir/package.json ]] || relais_abort \
    'Run --from-source from a ClaudeRelais checkout.\n' \
    'Lancer --from-source depuis un clone de ClaudeRelais.\n'
  (
    cd "$source_dir"
    npm ci --include=dev --no-fund --no-audit
    cargo build --release --locked
    cp -- "${CARGO_TARGET_DIR:-target}/release/claude-relais" "$stage/$asset"
    # The window needs the GTK and WebKitGTK headers: build it where they are.
    if pkg-config --exists webkit2gtk-4.1 gtk+-3.0 2>/dev/null; then
      cargo build --release --locked -p claude-relais-app
      cp -- "${CARGO_TARGET_DIR:-target}/release/claude-relais-app" "$stage/$app_asset"
    fi
  )
else
  [[ $(uname -s) == Linux && $(uname -m) == x86_64 ]] || relais_abort \
    'The release targets Linux x86_64. On other Linux hosts, build with --from-source.\n' \
    'Le binaire cible Linux x86_64. Sur un autre Linux, compiler avec --from-source.\n'
  for tool in sha256sum awk $([[ $source_type == files ]] || echo curl); do
    command -v "$tool" >/dev/null || relais_abort 'Install %s first.\n' 'Installer %s au préalable.\n' "$tool"
  done
  for file in SHA256SUMS "$asset" LICENSE THIRD_PARTY_NOTICES.txt "$app_asset"; do
    if [[ $file != SHA256SUMS ]]; then
      expected="$(awk -v file="$file" '$2==file {print $1}' "$stage/SHA256SUMS")"
      # A release packaged without the window installs the command alone.
      [[ $file != "$app_asset" || $expected ]] || continue
      [[ $expected =~ ^[0-9a-f]{64}$ ]] || \
        relais_abort 'Checksum mismatch. Nothing installed.\n' 'Somme de contrôle incorrecte. Installation annulée.\n'
    fi
    if [[ $source_type == files ]]; then
      cp -- "$release_dir/$file" "$stage/$file"
    else
      curl --proto '=https' --proto-redir '=https' --fail --silent --show-error --location --retry 2 \
        "https://github.com/$repo/releases/download/v$version/$file" -o "$stage/$file" || relais_abort \
        'Version %s could not be downloaded. In a checkout, build with --from-source.\n' \
        'Téléchargement de la version %s impossible. Dans un clone, compiler avec --from-source.\n' "$version"
    fi
    if [[ $file != SHA256SUMS && $(sha256sum "$stage/$file" | cut -d' ' -f1) != "$expected" ]]; then
      relais_abort 'Checksum mismatch. Nothing installed.\n' 'Somme de contrôle incorrecte. Installation annulée.\n'
    fi
  done
fi
chmod 700 "$stage/$asset"
[[ $("$stage/$asset" --version) == "claude-relais $version" ]] || \
  relais_abort 'Unexpected release version.\n' 'Version du binaire inattendue.\n'
fingerprint="$(sha256sum "$stage/$asset" | cut -d' ' -f1)"
destination="$managed/$fingerprint"
[[ ! -L $destination ]] || relais_abort 'Unexpected symlink in %s\n' 'Lien inattendu dans %s\n' "$destination"
mkdir -p -- "$destination"
if [[ $source_type != source ]]; then
  for file in LICENSE THIRD_PARTY_NOTICES.txt; do
    mv -fT -- "$stage/$file" "$destination/$file"
  done
fi
mv -fT -- "$stage/$asset" "$destination/claude-relais"
ln -s -- "$destination/claude-relais" "$stage/current"
if $owned; then
  mv -fT -- "$stage/current" "$target"
else
  ln -s -- "$destination/claude-relais" "$target"
fi
relais_message 'Claude Relais installed in %s\n' 'Claude Relais installé dans %s\n' "$target"
if [[ -f $stage/$app_asset ]]; then
  chmod 700 "$stage/$app_asset"
  mv -fT -- "$stage/$app_asset" "$destination/claude-relais-app"
  if [[ -e $app_target || -L $app_target ]] && ! $app_owned; then
    relais_message 'Path %s is already in use: the window is not linked.\n' 'Le chemin %s est déjà utilisé : la fenêtre reste sans lien.\n' "$app_target"
  else
    ln -s -- "$destination/claude-relais-app" "$stage/app"
    mv -fT -- "$stage/app" "$app_target"
    # Without WebKitGTK the window cannot start, and the command does not need it.
    if "$app_target" --version >/dev/null 2>&1 && "$app_target" --register "$app_target"; then
      relais_message 'The Claude Relais window is in your applications menu · claude-relais-app\n' \
        'La fenêtre Claude Relais est dans le menu des applications · claude-relais-app\n'
    else
      relais_message 'The Claude Relais window needs WebKitGTK 4.1 (libwebkit2gtk-4.1-0 on Debian and Ubuntu). The command works without it.\n' \
        'La fenêtre Claude Relais a besoin de WebKitGTK 4.1 (libwebkit2gtk-4.1-0 sous Debian et Ubuntu). La commande fonctionne sans.\n'
    fi
  fi
fi
# A service goes on with the build it was started with: it starts this one now.
"$target" service renew || relais_message \
  'The service may still run the previous version. Restart it · systemctl --user restart claude-relais.service\n' \
  'Le service tourne peut-être encore avec la version précédente. Le relancer · systemctl --user restart claude-relais.service\n'
state="${RELAIS_HOME:-${XDG_STATE_HOME:-$HOME/.local/state}/claude-relais}"
case "$mode" in
  --dedicated) "$target" setup --dedicated ;;
  --standard) "$target" setup --standard ;;
  --no-setup) ;;
  *) if [[ -t 0 && ! -f $state/machine.json ]]; then
       relais_message 'Use permission bypass on this dedicated machine? [y/N] ' 'Activer le contournement des permissions sur ce poste dédié ? [o/N] '
       read -r choice || choice=
       if [[ $choice =~ ^[oOyY]$ ]]; then "$target" setup --dedicated; else "$target" setup --standard; fi
     elif [[ ! -f $state/machine.json ]]; then
       # Nothing can be asked when the script comes through a pipe.
       relais_message 'Permissions stay standard. On a dedicated machine you trust · claude-relais setup --dedicated\n' \
         'Les permissions restent normales. Sur un poste dédié de confiance · claude-relais setup --dedicated\n'
     fi ;;
esac
if ! command -v claude-relais >/dev/null; then relais_message 'Add this folder to your PATH · %s\n' 'Ajouter ce dossier au PATH · %s\n' "$bin_dir"; fi
missing=
for tool in git claude tmux bwrap; do command -v "$tool" >/dev/null || missing+=" $tool"; done
[[ ! $missing ]] || relais_message 'Not found on this machine ·%s. See claude-relais doctor.\n' 'Introuvable sur ce poste ·%s. Voir claude-relais doctor.\n' "$missing"
"$target" --version
relais_message 'Open your project and run claude-relais.\n' 'Ouvrez votre projet et lancez claude-relais.\n'

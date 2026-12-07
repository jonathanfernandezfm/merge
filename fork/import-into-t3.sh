#!/usr/bin/env bash
# Copy Merge's threads, projects and preferences into a T3 Code home, keeping T3's own identity.
# Usage: fork/import-into-t3.sh [merge-home] [t3-home]   (defaults: ~/.merge ~/.t3)
set -euo pipefail

src="${1:-$HOME/.merge}/userdata"
home="${2:-$HOME/.t3}"
dst="$home/userdata"

[ -f "$src/statev2.sqlite" ] || { echo "no Merge database at $src/statev2.sqlite" >&2; exit 1; }
command -v sqlite3 >/dev/null || { echo "sqlite3 is required" >&2; exit 1; }

if [ -f "$dst/server-runtime.json" ]; then
  pid=$(sed -nE 's/.*"pid":([0-9]+).*/\1/p' "$dst/server-runtime.json")
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    echo "T3 Code is running (pid $pid). Quit it first." >&2
    exit 1
  fi
fi

backup="$home/userdata.backup-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$home"
if [ -d "$dst" ]; then
  mv "$dst" "$backup"
  cp -R "$backup" "$dst"
  echo "backed up $dst -> $backup"
else
  mkdir -p "$dst"
fi

rm -f "$dst"/state.sqlite* "$dst"/statev2.sqlite*
# VACUUM INTO reads a consistent snapshot, so Merge may keep running.
for db in statev2.sqlite state.sqlite; do
  [ -f "$src/$db" ] && sqlite3 "file:$src/$db?mode=ro" "VACUUM INTO '$dst/$db'"
done

for dir in attachments browser-artifacts themes; do
  [ -d "$src/$dir" ] && mkdir -p "$dst/$dir" && cp -R "$src/$dir/." "$dst/$dir/"
done

for file in client-settings.json keybindings.json keybindings-migrations; do
  [ -f "$src/$file" ] && cp "$src/$file" "$dst/$file"
done

# Merge's project settings are keyed by Merge's project ids, so Merge wins; T3-only keys (provider instances) stay.
if [ -f "$src/settings.json" ]; then
  python3 - "$dst/settings.json" "$src/settings.json" <<'PY'
import json, os, sys
target, source = sys.argv[1], sys.argv[2]
merged = json.load(open(target)) if os.path.exists(target) else {}
merged.update(json.load(open(source)))
with open(target, "w") as f:
    json.dump(merged, f, indent=2)
    f.write("\n")
PY
fi

count() { sqlite3 "file:$1?mode=ro" "select count(*) from $2"; }
echo "imported $(count "$dst/statev2.sqlite" orchestration_v2_projection_threads) threads and $(count "$dst/statev2.sqlite" projection_projects) projects into $dst"
echo "worktrees stay under ${1:-$HOME/.merge}/worktrees; do not delete that folder."
[ -d "$backup" ] && echo "undo: rm -rf '$dst' && mv '$backup' '$dst'"
exit 0

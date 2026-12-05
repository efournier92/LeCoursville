#!/bin/bash
set -euo pipefail

# Guided production rollback. Read-only unless a destructive action is both
# requested with --confirm and acknowledged with ROLLBACK_CONFIRM=YES.
#
# Usage: bash scripts/prod/rollback.sh <hosting|functions|rules|storage-rules|features|all>
#          [path] [--project lecoursville] [--confirm]

REPO_ROOT=${REPO_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}
ACTION=""
EXTRA_PATH=""
PROJECT="lecoursville"
CONFIRM=0

usage() {
  cat <<'EOF'
Usage: bash scripts/prod/rollback.sh <action> [path] [--project <id>] [--confirm]

Actions:
  hosting          print console Hosting rollback steps and the previous release id
  functions        list deployed functions and delete them when confirmed
  rules            deploy a database rules snapshot via a throwaway config
  storage-rules    deploy storage.rules.prod or a snapshot via a throwaway config
  features         restore a features-before-seed-*.json snapshot
  all              print the ordered rollback runbook and stop

Options:
  path             rules or storage-rules snapshot (optional)
  --project <id>   lecoursville or lecoursville-dev (default lecoursville)
  --confirm        perform a destructive action
  --help           show this help

Destructive actions also require ROLLBACK_CONFIRM=YES in the environment.
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --help|-h)
      usage
      exit 0
      ;;
    --project)
      if [ $# -lt 2 ]; then
        echo "ERROR: --project needs a value" >&2
        exit 2
      fi
      PROJECT="$2"
      shift 2
      ;;
    --confirm)
      CONFIRM=1
      shift
      ;;
    --*)
      echo "ERROR: unknown argument: $1" >&2
      usage >&2
      exit 2
      ;;
    *)
      if [ -z "$ACTION" ]; then
        ACTION="$1"
      elif [ -z "$EXTRA_PATH" ]; then
        EXTRA_PATH="$1"
      else
        echo "ERROR: unexpected argument: $1" >&2
        exit 2
      fi
      shift
      ;;
  esac
done

case "$PROJECT" in
  lecoursville|lecoursville-dev) ;;
  *)
    echo "ERROR: --project $PROJECT is not allowed; expected lecoursville or lecoursville-dev" >&2
    exit 2
    ;;
esac

case "$ACTION" in
  hosting|functions|rules|storage-rules|features|all) ;;
  "")
    echo "ERROR: an action is required" >&2
    usage >&2
    exit 2
    ;;
  *)
    echo "ERROR: unknown action: $ACTION" >&2
    usage >&2
    exit 2
    ;;
esac

if [ "$CONFIRM" -eq 1 ]; then
  MODE="WRITE"
else
  MODE="GUIDED"
fi

echo "=== Production rollback ==="
echo "Mode: $MODE"
echo "Action: $ACTION"
echo "Project: $PROJECT"
echo "Git SHA: $(git -C "$REPO_ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)"
echo "Timestamp: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo ""

require_destructive_ack() {
  if [ "$CONFIRM" -ne 1 ] || [ "${ROLLBACK_CONFIRM:-}" != "YES" ]; then
    return 1
  fi
  return 0
}

rollback_hosting() {
  echo "Hosting rollback is a console action."
  echo "1. Open https://console.firebase.google.com/project/$PROJECT/hosting/sites"
  echo "2. Open Release history and identify the previous working release id."
  echo "3. Click Rollback on that release and confirm."
  echo ""
  echo "Recent release ids (read-only best effort):"
  if firebase hosting:releases:list --project "$PROJECT" 2>/dev/null | head -n 12; then
    echo ""
  else
    echo "  (firebase hosting:releases:list is unavailable or failed; use the console list above)"
  fi
  echo "This script never runs a hidden rollback command."
}

parse_function_names() {
  node -e '
let s = "";
process.stdin.on("data", (d) => { s += d; }).on("end", () => {
  const names = new Set();
  for (const line of s.split("\n")) {
    const m = line.match(/[│|]\s*([A-Za-z][A-Za-z0-9_-]*)\s*[│|]/);
    if (!m) continue;
    if (["Function", "Trigger", "Location", "Codebase"].includes(m[1])) continue;
    names.add(m[1]);
  }
  process.stdout.write([...names].join(" "));
});'
}

rollback_functions() {
  echo "Reading deployed functions..."
  local listing
  if ! listing=$(firebase functions:list --project "$PROJECT" 2>&1); then
    echo "ERROR: firebase functions:list failed" >&2
    echo "$listing" >&2
    exit 1
  fi
  printf '%s\n' "$listing"
  echo ""
  local names
  names=$(printf '%s\n' "$listing" | parse_function_names)
  if [ -z "$names" ]; then
    echo "No functions parsed from the listing. Nothing to delete."
    return
  fi
  if require_destructive_ack; then
    echo "Deleting: $names"
    # shellcheck disable=SC2086
    firebase functions:delete $names --force --project "$PROJECT"
  else
    echo "Would run:"
    echo "  firebase functions:delete $names --force --project $PROJECT"
    echo "Re-run with --confirm and ROLLBACK_CONFIRM=YES to delete."
  fi
}

render_temp_config() {
  local key=$1
  local rules_path=$2
  local tmp_file=$3
  printf '{\n  "%s": {\n    "rules": %s\n  }\n}\n' \
    "$key" "$(node -e 'process.stdout.write(JSON.stringify(process.argv[1]))' "$rules_path")" > "$tmp_file"
}

rollback_rules() {
  local rules_path=${EXTRA_PATH:-}
  if [ -z "$rules_path" ]; then
    rules_path=$(ls -1t "$REPO_ROOT"/prod-backups/*/database-rules-live.json 2>/dev/null | head -n 1 || true)
  fi
  if [ -z "$rules_path" ] || [ ! -f "$rules_path" ]; then
    echo "ERROR: no live rules snapshot found. Run npm run prod:backup first, or pass a JSON rules path." >&2
    echo "NOTE: database-rules/2026-10-04/before.json is not strict JSON and cannot be deployed directly." >&2
    exit 1
  fi
  if ! node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));' "$rules_path" 2>/dev/null; then
    echo "ERROR: $rules_path is not valid JSON; refusing to deploy." >&2
    exit 1
  fi
  echo "Rules snapshot: $rules_path"
  if ! require_destructive_ack; then
    echo "Would deploy this snapshot via a throwaway firebase config."
    echo "Re-run with --confirm and ROLLBACK_CONFIRM=YES to deploy."
    return
  fi
  local tmp_dir
  tmp_dir=$(mktemp -d)
  render_temp_config database "$rules_path" "$tmp_dir/firebase.json"
  firebase deploy --only database --config "$tmp_dir/firebase.json" --project "$PROJECT"
  rm -rf "$tmp_dir"
}

rollback_storage_rules() {
  local rules_path=${EXTRA_PATH:-}
  if [ -z "$rules_path" ]; then
    rules_path=$(ls -1t "$REPO_ROOT"/prod-backups/*/storage-rules-live.rules 2>/dev/null | head -n 1 || true)
  fi
  if [ -z "$rules_path" ] || [ ! -f "$rules_path" ]; then
    echo "ERROR: no live storage rules snapshot found. Export the live rules from the Firebase console before deploy, or pass a path." >&2
    exit 1
  fi
  echo "Storage rules snapshot: $rules_path"
  if ! require_destructive_ack; then
    echo "Would deploy this snapshot via a throwaway firebase config."
    echo "Re-run with --confirm and ROLLBACK_CONFIRM=YES to deploy."
    return
  fi
  local tmp_dir
  tmp_dir=$(mktemp -d)
  render_temp_config storage "$rules_path" "$tmp_dir/firebase.json"
  firebase deploy --only storage --config "$tmp_dir/firebase.json" --project "$PROJECT"
  rm -rf "$tmp_dir"
}

rollback_features() {
  local backup=${EXTRA_PATH:-}
  if [ -z "$backup" ]; then
    backup=$(ls -1t "$REPO_ROOT"/prod-backups/features-before-seed-*.json 2>/dev/null | head -n 1 || true)
  fi
  if [ -z "$backup" ] || [ ! -f "$backup" ]; then
    echo "ERROR: no features-before-seed-*.json backup found in $REPO_ROOT/prod-backups/" >&2
    exit 1
  fi
  echo "Feature snapshot: $backup"
  if [ "$CONFIRM" -ne 1 ]; then
    echo "Would run:"
    echo "  node scripts/prod/seed-features.mjs --project $PROJECT --file $backup --confirm"
    echo "Re-run with --confirm to restore."
    return
  fi
  node "$REPO_ROOT/scripts/prod/seed-features.mjs" --project "$PROJECT" --file "$backup" --confirm
}

rollback_all() {
  echo "Ordered rollback runbook (stop when the incident is contained):"
  echo ""
  echo "1. Hosting:"
  echo "   bash scripts/prod/rollback.sh hosting --project $PROJECT"
  echo "2. Functions:"
  echo "   bash scripts/prod/rollback.sh functions --project $PROJECT --confirm"
  echo "   (also export ROLLBACK_CONFIRM=YES)"
  echo "3. Database rules (use the live snapshot written by prod:backup):"
  echo "   bash scripts/prod/rollback.sh rules prod-backups/<stamp>/database-rules-live.json --project $PROJECT --confirm"
  echo "   (also export ROLLBACK_CONFIRM=YES)"
  echo "4. Storage rules (use the live console export):"
  echo "   bash scripts/prod/rollback.sh storage-rules prod-backups/<stamp>/storage-rules-live.rules --project $PROJECT --confirm"
  echo "   (also export ROLLBACK_CONFIRM=YES)"
  echo "5. Feature flags:"
  echo "   bash scripts/prod/rollback.sh features --project $PROJECT --confirm"
  echo ""
  echo "Data restore is separate: use scripts/prod/restore.mjs against the emulator first."
  echo "No commands were run."
}

case "$ACTION" in
  hosting) rollback_hosting ;;
  functions) rollback_functions ;;
  rules) rollback_rules ;;
  storage-rules) rollback_storage_rules ;;
  features) rollback_features ;;
  all) rollback_all ;;
esac

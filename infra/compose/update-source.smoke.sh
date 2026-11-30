#!/usr/bin/env bash
# Exercise updates without a container engine or access to deployment data.
set -euo pipefail

root="$(cd "$(dirname "$0")" && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/update-source-smoke.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }

project="$scratch/project with spaces"
mkdir -p "$project/infra/compose" "$project/data" "$scratch/bin"
project="$(cd "$project" && pwd -P)"
cp "$root/update-source.sh" "$project/infra/compose/update-source.sh"
printf 'TUNNEL_TOKEN=fake-existing-token\n' > "$project/.env.tunnel.local"
cp "$project/.env.tunnel.local" "$scratch/original.env"
printf 'existing data\n' > "$project/data/keep"
cp "$project/data/keep" "$scratch/original.data"

cat > "$scratch/bin/podman" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
[[ "$PWD" == "$SMOKE_PROJECT" ]] || { echo 'Wrong working directory' >&2; exit 80; }
[[ "${1:-}" == compose ]] || { echo 'Expected compose command' >&2; exit 81; }
verb=""
for argument in "$@"; do
  case "$argument" in
    config|ps|build|up) verb="$argument"; break ;;
  esac
done
[[ -n "$verb" ]] || exit 82
printf '%s\n' "$verb" >> "$SMOKE_CALLS"
case "$verb" in
  config) ;;
  ps) [[ "$SMOKE_HAS_DEPLOYMENT" == 0 ]] || echo fake-existing-container ;;
  build) exit "$SMOKE_BUILD_EXIT" ;;
  up)
    for argument in "$@"; do
      case "$argument" in --volumes|--renew-anon-volumes) exit 83 ;; esac
    done
    ;;
esac
STUB
chmod +x "$scratch/bin/podman"

run_update() {
  PATH="$scratch/bin:$PATH" \
    SMOKE_PROJECT="$project" SMOKE_CALLS="$scratch/calls" \
    SMOKE_HAS_DEPLOYMENT="${SMOKE_HAS_DEPLOYMENT:-1}" \
    SMOKE_BUILD_EXIT="${SMOKE_BUILD_EXIT:-0}" \
    bash "$project/infra/compose/update-source.sh" podman
}

# The script finds its deployment from another working directory and preserves its files.
run_update > "$scratch/output" 2>&1 || fail "existing deployment update failed: $(cat "$scratch/output")"
printf 'config\nps\nbuild\nup\n' > "$scratch/expected-calls"
cmp -s "$scratch/calls" "$scratch/expected-calls" || fail 'unexpected update sequence'
cmp -s "$project/.env.tunnel.local" "$scratch/original.env" || fail 'environment file changed'
cmp -s "$project/data/keep" "$scratch/original.data" || fail 'existing data changed'
echo 'Existing deployment and data preservation: passed'

: > "$scratch/calls"
set +e
SMOKE_BUILD_EXIT=17 run_update > "$scratch/output" 2>&1
status=$?
set -e
[[ "$status" == 17 ]] || fail 'build failure was not propagated'
if grep -Fxq up "$scratch/calls"; then fail 'services updated after a failed build'; fi
echo 'Failed build leaves running deployment alone: passed'

: > "$scratch/calls"
if SMOKE_HAS_DEPLOYMENT=0 run_update > "$scratch/output" 2>&1; then
  fail 'accepted an engine without the existing deployment'
fi
if grep -Eq '^(build|up)$' "$scratch/calls"; then
  fail 'built or started a fresh deployment on the wrong engine'
fi
echo 'Engine without existing deployment refused: passed'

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
case "${1:-}" in
  inspect)
    printf 'inspect\n' >> "$SMOKE_CALLS"
    echo fake-source-image
    exit 0
    ;;
  run)
    printf 'disk\n' >> "$SMOKE_CALLS"
    [[ " $* " == *' fake-source-image '* ]] || exit 84
    echo "$SMOKE_FREE_GIB"
    exit "$SMOKE_DISK_EXIT"
    ;;
esac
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
ln -s podman "$scratch/bin/docker"

run_update() {
  PATH="$scratch/bin:$PATH" \
    SMOKE_PROJECT="$project" SMOKE_CALLS="$scratch/calls" \
    SMOKE_HAS_DEPLOYMENT="${SMOKE_HAS_DEPLOYMENT:-1}" \
    SMOKE_BUILD_EXIT="${SMOKE_BUILD_EXIT:-0}" \
    SMOKE_FREE_GIB="${SMOKE_FREE_GIB:-20}" SMOKE_DISK_EXIT="${SMOKE_DISK_EXIT:-0}" \
    bash "$project/infra/compose/update-source.sh" "${SMOKE_ENGINE:-docker}"
}

# The script finds its deployment from another working directory and preserves its files.
run_update > "$scratch/output" 2>&1 || fail "existing deployment update failed: $(cat "$scratch/output")"
printf 'config\nps\nps\ninspect\ndisk\nbuild\nup\n' > "$scratch/expected-calls"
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

: > "$scratch/calls"
if SMOKE_ENGINE=podman SMOKE_FREE_GIB=19 run_update > "$scratch/output" 2>&1; then
  fail 'accepted insufficient engine disk space'
fi
if grep -Eq '^(build|up)$' "$scratch/calls"; then
  fail 'built or updated services with insufficient disk space'
fi
grep -Fq '19GiB' "$scratch/output" || fail 'missing available disk space in error'
grep -Fq '20GiB' "$scratch/output" || fail 'missing required disk space in error'
echo 'Low engine disk space stops before building: passed'

: > "$scratch/calls"
if SMOKE_DISK_EXIT=23 run_update > "$scratch/output" 2>&1; then
  fail 'continued when engine disk inspection failed'
fi
if grep -Eq '^(build|up)$' "$scratch/calls"; then
  fail 'built or updated services without a disk reading'
fi
echo 'Failed engine disk inspection stops before building: passed'

: > "$scratch/calls"
if SMOKE_FREE_GIB=unknown run_update > "$scratch/output" 2>&1; then
  fail 'continued with an invalid disk reading'
fi
if grep -Eq '^(build|up)$' "$scratch/calls"; then
  fail 'built or updated services with an invalid disk reading'
fi
echo 'Invalid engine disk reading stops before building: passed'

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
printf 'TUNNEL_TOKEN=fake-existing-token\nSUPERVISOR_DATA_SOURCE=/fake/previous-engine/appdata\n' > "$project/.env.tunnel.local"
cp "$project/.env.tunnel.local" "$scratch/original.env"
printf 'existing data\n' > "$project/data/keep"
cp "$project/data/keep" "$scratch/original.data"

cat > "$scratch/bin/podman" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
[[ "$PWD" == "$SMOKE_PROJECT" ]] || { echo 'Wrong working directory' >&2; exit 80; }
case "${1:-}" in
  image)
    printf 'helper-image\n' >> "$SMOKE_CALLS"
    [[ "$SMOKE_HELPER_PRESENT" == 1 ]]
    exit
    ;;
  pull)
    printf 'pull\n' >> "$SMOKE_CALLS"
    [[ "${2:-}" == fake-probe-image ]] || exit 85
    exit "$SMOKE_PULL_EXIT"
    ;;
  inspect)
    [[ "$*" == *'.Mounts'* ]] || exit 84
    printf 'storage\n' >> "$SMOKE_CALLS"
    echo /fake-engine/appdata
    exit 0
    ;;
  run)
    printf 'disk\n' >> "$SMOKE_CALLS"
    [[ " $* " == *' fake-probe-image '* ]] || exit 84
    echo "$SMOKE_FREE_GIB"
    exit "$SMOKE_DISK_EXIT"
    ;;
esac
[[ "${1:-}" == compose ]] || { echo 'Expected compose command' >&2; exit 81; }
if [[ " $* " == *' config --images data-init '* ]]; then
  printf 'probe-image\n' >> "$SMOKE_CALLS"
  echo fake-probe-image
  exit 0
fi
if [[ " $* " == *' compose '* && " $* " == *' pull '* ]]; then
  [[ " $* " == *' --ignore-buildable '* && " $* " == *' --policy missing '* ]] || exit 88
  printf 'pull-services\n' >> "$SMOKE_CALLS"
  exit 0
fi
verb=""
for argument in "$@"; do
  case "$argument" in
    config|ps|build|create|up) verb="$argument"; break ;;
  esac
done
[[ -n "$verb" ]] || exit 82
printf '%s\n' "$verb" >> "$SMOKE_CALLS"
case "$verb" in
  config) ;;
  ps)
    if [[ " $* " == *' data-init '* ]]; then
      echo fake-data-init
    else
      [[ "$SMOKE_HAS_DEPLOYMENT" == 0 ]] || echo fake-existing-container
    fi
    ;;
  build) exit "$SMOKE_BUILD_EXIT" ;;
  create) ;;
  up)
    for argument in "$@"; do
      case "$argument" in --volumes|--renew-anon-volumes) exit 83 ;; esac
    done
    if [[ "$SMOKE_HAS_DEPLOYMENT" == 0 ]]; then
      grep -Fxq pull-services "$SMOKE_CALLS" || exit 86
    fi
    case "$SMOKE_ENGINE" in
      docker) expected_source=appdata ;;
      podman) expected_source=/fake-engine/appdata ;;
    esac
    [[ "${SUPERVISOR_DATA_SOURCE:-}" == "$expected_source" ]] || {
      echo 'Supervisor would use data from a different engine' >&2
      exit 87
    }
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
    SMOKE_HELPER_PRESENT="${SMOKE_HELPER_PRESENT:-1}" SMOKE_PULL_EXIT="${SMOKE_PULL_EXIT:-0}" \
    SUPERVISOR_DATA_SOURCE=/fake/previous-engine/appdata \
    SMOKE_ENGINE="${SMOKE_ENGINE:-docker}" \
    bash "$project/infra/compose/update-source.sh" "${SMOKE_ENGINE:-docker}"
}

# The script finds its deployment from another working directory and preserves its files.
run_update > "$scratch/output" 2>&1 || fail "existing deployment update failed: $(cat "$scratch/output")"
printf 'config\nprobe-image\nhelper-image\ndisk\nbuild\npull-services\nup\n' > "$scratch/expected-calls"
cmp -s "$scratch/calls" "$scratch/expected-calls" || fail 'unexpected update sequence'
cmp -s "$project/.env.tunnel.local" "$scratch/original.env" || fail 'environment file changed'
cmp -s "$project/data/keep" "$scratch/original.data" || fail 'existing data changed'
echo 'Docker uses its own appdata despite a copied path and preserves existing files: passed'

: > "$scratch/calls"
set +e
SMOKE_BUILD_EXIT=17 run_update > "$scratch/output" 2>&1
status=$?
set -e
[[ "$status" == 17 ]] || fail 'build failure was not propagated'
if grep -Fxq up "$scratch/calls"; then fail 'services updated after a failed build'; fi
echo 'Failed build leaves running deployment alone: passed'

: > "$scratch/calls"
SMOKE_HAS_DEPLOYMENT=0 SMOKE_HELPER_PRESENT=0 run_update > "$scratch/output" 2>&1 ||
  fail "first Docker installation failed: $(cat "$scratch/output")"
grep -Fxq pull "$scratch/calls" || fail 'missing helper image was not pulled'
grep -Fxq up "$scratch/calls" || fail 'fresh deployment was not started'
echo 'First Docker installation without existing images or containers: passed'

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

: > "$scratch/calls"
SMOKE_ENGINE=podman SMOKE_HAS_DEPLOYMENT=0 run_update > "$scratch/output" 2>&1 ||
  fail "first Podman installation failed: $(cat "$scratch/output")"
printf 'config\nprobe-image\nhelper-image\ndisk\nbuild\npull-services\ncreate\nps\nstorage\nup\n' > "$scratch/expected-calls"
cmp -s "$scratch/calls" "$scratch/expected-calls" || fail 'Podman storage was not prepared before starting services'
cmp -s "$project/.env.tunnel.local" "$scratch/original.env" || fail 'Podman setup changed the environment file'
cmp -s "$project/data/keep" "$scratch/original.data" || fail 'Podman setup changed existing data'
echo 'Podman resolves its current appdata mountpoint despite a copied path: passed'

: > "$scratch/calls"
if SMOKE_HELPER_PRESENT=0 SMOKE_PULL_EXIT=24 run_update > "$scratch/output" 2>&1; then
  fail 'continued after the disk helper image could not be pulled'
fi
if grep -Eq '^(disk|build|up)$' "$scratch/calls"; then fail 'continued after a failed helper pull'; fi
echo 'Failed helper image pull stops before building: passed'

#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: bash infra/compose/update-source.sh <docker|podman>"
}

if [[ $# -ne 1 ]]; then
  usage >&2
  exit 2
fi

case "$1" in
  docker|podman) engine="$1" ;;
  -h|--help) usage; exit 0 ;;
  *) usage >&2; exit 2 ;;
esac

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"

if [[ ! -f .env.tunnel.local ]]; then
  echo "Missing .env.tunnel.local. Copy infra/compose/.env.tunnel.example and set the URL and tunnel token." >&2
  exit 1
fi
if ! command -v "$engine" >/dev/null 2>&1; then
  echo "$engine is not installed or is not on PATH." >&2
  exit 1
fi

compose=(
  "$engine" compose --env-file .env.tunnel.local
  -f infra/compose/docker-compose.standalone.yml
  -f infra/compose/docker-compose.source-tunnel.yml
)

# API and worker always use appdata. A path copied from another engine would split their data.
export SUPERVISOR_DATA_SOURCE=appdata
"${compose[@]}" config --quiet
echo "Checking free space in $engine image storage..."
image="$("${compose[@]}" config --images data-init)"
if ! "$engine" image inspect "$image" >/dev/null 2>&1; then
  "$engine" pull "$image"
fi
# A container's root filesystem reports the engine's storage, including a remote VM's disk.
if ! free_gib="$("$engine" run --rm --pull never --network none --read-only --entrypoint sh "$image" -c '
  df -Pk / | awk "NR == 2 { print int(\$4 / 1048576) }"
')" || [[ ! "$free_gib" =~ ^[0-9]+$ ]]; then
  echo "Could not read free space in $engine image storage. Stopping before build." >&2
  exit 1
fi
min_free_gib=20
if ((free_gib < min_free_gib)); then
  echo "Only ${free_gib}GiB free in $engine image storage; updates need at least ${min_free_gib}GiB." >&2
  echo "Free unused build cache or increase the engine's disk size, then retry." >&2
  exit 1
fi
echo "Engine storage: ${free_gib}GiB free (minimum ${min_free_gib}GiB)."

echo "Building source images..."
# The app processes share one image; serialize the two builds to keep memory bounded.
COMPOSE_PARALLEL_LIMIT=1 "${compose[@]}" build api computer

echo "Pulling missing service images..."
"${compose[@]}" pull --ignore-buildable --policy missing

if [[ "$engine" == podman ]]; then
  # Bind the same data so bot homes work without named-volume subpath support.
  echo "Preparing Podman bot home storage..."
  "${compose[@]}" create --no-build --pull never data-init
  data_init="$("${compose[@]}" ps --all --quiet data-init)"
  SUPERVISOR_DATA_SOURCE="$("$engine" inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Source}}{{end}}{{end}}' "$data_init")"
  if [[ "$SUPERVISOR_DATA_SOURCE" != /* ]]; then
    echo "Could not locate the appdata volume. Stopping before starting services." >&2
    exit 1
  fi
fi

echo "Starting services and waiting for health checks..."
"${compose[@]}" up -d --no-build --pull never --wait --wait-timeout 180
echo "Source deployment is ready. Data and secrets are stored in persistent volumes."

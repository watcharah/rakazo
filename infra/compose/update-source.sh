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
  echo "Missing .env.tunnel.local. Use the existing deployment's environment file." >&2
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

"${compose[@]}" config --quiet
existing="$("${compose[@]}" ps --all --quiet)"
if [[ -z "$existing" ]]; then
  echo "No existing source-tunnel deployment found on $engine. Use its original engine." >&2
  exit 1
fi

echo "Checking free space in $engine image storage..."
supervisor="$("${compose[@]}" ps --all --quiet supervisor)"
if [[ -z "$supervisor" ]]; then
  echo "Cannot check engine storage without the existing supervisor image." >&2
  exit 1
fi
image="$("$engine" inspect --format '{{.Image}}' "$supervisor")"
# A container's root filesystem reports the engine's storage, including a remote VM's disk.
if ! free_gib="$("$engine" run --rm --pull never --network none --read-only --entrypoint node "$image" -e '
  const { statfsSync } = require("node:fs");
  const disk = statfsSync("/", { bigint: true });
  process.stdout.write(String(disk.bavail * disk.bsize / (1024n ** 3n)));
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

echo "Updating services and waiting for health checks..."
"${compose[@]}" up -d --no-build --pull never --wait --wait-timeout 180
echo "Updated using the existing data and secrets volumes."

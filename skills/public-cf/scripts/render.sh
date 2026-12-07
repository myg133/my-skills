#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "usage: $0 <template> <output> [REQUIRED_ENV ...]" >&2
  echo "example: $0 templates/k8s/sidecar-patch.yaml rendered/patch.yaml NAMESPACE DEPLOYMENT IMAGE TOKEN_SECRET TOKEN_KEY" >&2
  exit 2
}

[[ $# -ge 2 ]] || usage
template=$1
output=$2
shift 2

[[ -f "$template" ]] || { echo "template not found: $template" >&2; exit 1; }
command -v envsubst >/dev/null 2>&1 || { echo "envsubst not found (install gettext)" >&2; exit 1; }

for name in "$@"; do
  [[ -n "${!name:-}" ]] || { echo "missing required env: $name" >&2; exit 2; }
done

mkdir -p "$(dirname "$output")"
umask 077
envsubst < "$template" > "$output"

if grep -nE '\$\{[A-Z_][A-Z0-9_]*\}' "$output" >/dev/null 2>&1; then
  echo "unresolved placeholders remain in $output:" >&2
  grep -nE '\$\{[A-Z_][A-Z0-9_]*\}' "$output" >&2 || true
  exit 1
fi

echo "rendered: $output"

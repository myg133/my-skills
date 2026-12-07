#!/usr/bin/env bash
set -euo pipefail

: "${NAMESPACE:?set NAMESPACE}"
SECRET_NAME=${SECRET_NAME:-cloudflared-token}
TOKEN_KEY=${TOKEN_KEY:-token}

if [[ -n "${TUNNEL_TOKEN:-}" ]]; then
  token=$TUNNEL_TOKEN
else
  read -rsp "Tunnel token: " token
  echo
fi

[[ -n "$token" ]] || { echo "empty token" >&2; exit 2; }
command -v kubectl >/dev/null 2>&1 || { echo "kubectl not found" >&2; exit 1; }

kubectl -n "$NAMESPACE" create secret generic "$SECRET_NAME" \
  --from-literal="${TOKEN_KEY}=${token}" \
  --dry-run=client -o yaml | kubectl apply -f -

unset token
echo "secret ${NAMESPACE}/${SECRET_NAME} applied (key: ${TOKEN_KEY})"

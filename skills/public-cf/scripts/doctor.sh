#!/usr/bin/env bash
set -euo pipefail

: "${NAMESPACE:?set NAMESPACE}"
: "${PUBLIC_HOST:?set PUBLIC_HOST}"
LABEL_SELECTOR=${LABEL_SELECTOR:-app.kubernetes.io/name=cloudflared}
CONTAINER_NAME=${CONTAINER_NAME:-cloudflared}
TOKEN_SECRET=${TOKEN_SECRET:-cloudflared-token}

command -v kubectl >/dev/null 2>&1 || { echo "kubectl not found" >&2; exit 1; }

echo "context: $(kubectl config current-context 2>/dev/null || echo unknown)"
echo "namespace: $NAMESPACE"
echo "selector: $LABEL_SELECTOR"

kubectl -n "$NAMESPACE" get pods -l "$LABEL_SELECTOR" -o wide || true
if ! kubectl -n "$NAMESPACE" get secret "$TOKEN_SECRET" >/dev/null 2>&1; then
  echo "WARN secret ${NAMESPACE}/${TOKEN_SECRET} not found"
fi

registered=0
while IFS= read -r pod; do
  [[ -n "$pod" ]] || continue
  echo "== $pod"
  logs=$(kubectl -n "$NAMESPACE" logs "$pod" -c "$CONTAINER_NAME" --tail=300 2>/dev/null || true)
  if grep -q 'Registered tunnel connection' <<<"$logs"; then
    echo "OK   tunnel connection registered"
    registered=$((registered + 1))
  else
    echo "WARN no 'Registered tunnel connection' in last 300 lines"
    grep -E 'ERR|WRN|Provided Tunnel token|failed' <<<"$logs" | tail -10 || true
  fi
done < <(kubectl -n "$NAMESPACE" get pods -l "$LABEL_SELECTOR" -o name 2>/dev/null | sed 's#^pod/##')

if [[ "$registered" -eq 0 ]]; then
  echo "FAIL no registered cloudflared connectors found"
fi

echo "== public endpoint"
code=$(curl -sS -m 20 -o /dev/null -w '%{http_code}' "https://${PUBLIC_HOST}/health" 2>/dev/null || true)
echo "https://${PUBLIC_HOST}/health -> ${code:-000}"
if [[ ! "$code" =~ ^[23] ]]; then
  echo "FAIL public health check"
fi

echo "hint: for sidecar mode set LABEL_SELECTOR='public-cf/cloudflared=true'"
[[ "$registered" -gt 0 && "$code" =~ ^[23] ]]

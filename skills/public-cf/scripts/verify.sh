#!/usr/bin/env bash
set -euo pipefail

[[ $# -ge 1 ]] || {
  echo "usage: $0 <public-host> [path ...]" >&2
  echo "example: $0 app.example.com / /health /ready" >&2
  exit 2
}

host=$1
shift
paths=("$@")
if [[ ${#paths[@]} -eq 0 ]]; then
  paths=(/ /health /ready)
fi

command -v curl >/dev/null 2>&1 || { echo "curl not found" >&2; exit 1; }

failed=0
for path in "${paths[@]}"; do
  url="https://${host}${path}"
  code=$(curl -sS -m 20 -o /dev/null -w '%{http_code}' "$url" 2>/dev/null || true)
  if [[ "$code" =~ ^[23] ]]; then
    echo "OK   $code  $url"
  else
    echo "FAIL $code  $url"
    failed=1
  fi
done

headers=$(curl -sS -m 20 -D - -o /dev/null "https://${host}/" 2>/dev/null || true)
if grep -qi '^server: cloudflare' <<<"$headers"; then
  echo "OK   server: cloudflare"
else
  echo "WARN missing 'server: cloudflare' header; check DNS/proxy status"
fi
if grep -qi '^cf-ray:' <<<"$headers"; then
  echo "OK   cf-ray present"
else
  echo "WARN missing cf-ray header"
fi

if [[ -n "${API_PATH:-}" ]]; then
  cache=$(curl -sS -m 20 -D - -o /dev/null "https://${host}${API_PATH}" 2>/dev/null | awk -F': ' 'tolower($1)=="cf-cache-status"{print $2}' | tr -d '\r' | tail -1)
  echo "INFO cf-cache-status for ${API_PATH}: ${cache:-<missing>}"
  if [[ "$cache" == "HIT" ]]; then
    echo "WARN API path appears cached; add a cache bypass rule"
    failed=1
  fi
fi

exit "$failed"

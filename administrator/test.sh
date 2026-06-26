#!/usr/bin/env bash
#
# Administrator smoke test — exercises the HTTP contract WITHOUT touching GitHub.
# It starts the service with a dummy token and no GH_OWNER/PROJECT_NUMBER, so every
# op that would call `gh` is short-circuited by validation/env gates (400/401/503).
# This guards server.mjs against regressions to its auth, validation, and routing
# without needing a live repo/board.
#
# Usage:  bash administrator/test.sh
# Exit:   0 if all assertions pass, 1 otherwise.

set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT="${ADMIN_TEST_PORT:-8791}"
BASE="http://localhost:${PORT}"
TOKEN="smoketoken"
PASS=0; FAIL=0

# node --check first — a syntax error should fail loudly and early.
if ! node --check "${HERE}/server.mjs"; then
  echo "FAIL: server.mjs has a syntax error"; exit 1
fi

ADMIN_TOKEN="${TOKEN}" ADMIN_PORT="${PORT}" node "${HERE}/server.mjs" >/tmp/admin_smoke.log 2>&1 &
SRV=$!
trap 'kill ${SRV} 2>/dev/null' EXIT
# wait for listen
for _ in $(seq 1 20); do curl -s "${BASE}/healthz" >/dev/null 2>&1 && break; sleep 0.2; done

# check <description> <expected-code> <actual-code>
check() {
  if [ "$2" = "$3" ]; then echo "  ok   $1 ($3)"; PASS=$((PASS+1));
  else echo "  FAIL $1 — expected $2, got $3"; FAIL=$((FAIL+1)); fi
}
code() { # code METHOD PATH [data]
  if [ "$1" = "GET" ]; then curl -s -o /dev/null -w '%{http_code}' "${BASE}$2";
  else curl -s -o /dev/null -w '%{http_code}' -X "$1" "${BASE}$2" \
        -H "Authorization: Bearer ${TOKEN}" -H "Content-Type: application/json" -d "${3:-}"; fi
}

echo "Administrator smoke test on ${BASE}"
check "healthz 200"                 200 "$(code GET /healthz)"
check "no-auth POST 401"            401 "$(curl -s -o /dev/null -w '%{http_code}' -X POST ${BASE}/transition)"
check "unknown op 400"              400 "$(code POST /transition '{"op":"frobnicate","idempotency_key":"x"}')"
check "missing idempotency_key 400" 400 "$(code POST /transition '{"op":"register_context","requester":"me"}')"
check "update_context missing fields 400" 400 "$(code POST /transition '{"op":"update_context","idempotency_key":"x","requester":"me"}')"
check "update_context bad section 400"    400 "$(code POST /transition '{"op":"update_context","idempotency_key":"x","section":"Nope","summary":"h","requester":"me"}')"
check "set_mvp_wave bad wave 400"   400 "$(code POST /transition '{"op":"set_mvp_wave","idempotency_key":"x","epic_id":"e","wave":"later","requester":"me"}')"
check "advance bad stage 400"       400 "$(code POST /transition '{"op":"advance","idempotency_key":"x","story_id":"s","from":"ba","to":"bogus","requester":"me"}')"
check "valid op, no board env 503"  503 "$(code POST /transition '{"op":"update_context","idempotency_key":"x","section":"Stack","summary":"node","requester":"me"}')"
check "404 unknown route"           404 "$(code GET /nope)"

echo "----"
echo "PASS=${PASS} FAIL=${FAIL}"
[ "${FAIL}" -eq 0 ]

#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"

plan_path="${1:-supabase-production-plan.json}"
test -f "$plan_path" || { echo "production plan missing: $plan_path" >&2; exit 1; }
test "${GITHUB_REF:-}" = "refs/heads/main" || { echo "canonical main ref required" >&2; exit 1; }
release_sha="${BACKYRD_CANONICAL_MAIN_SHA:-${GITHUB_SHA:-}}"
test "$release_sha" = "$(git rev-parse HEAD)" || { echo "canonical main SHA mismatch" >&2; exit 1; }
test "$(jq -r '.canonicalMainSha' "$plan_path")" = "$release_sha" || { echo "plan SHA mismatch" >&2; exit 1; }
test "$(jq -r '.projectRef' "$plan_path")" = "hjgcrrzfjchzqoegcywn" || { echo "Production project mismatch" >&2; exit 1; }
test "$(supabase --version)" = "$(jq -r '.supabaseCliVersion' "$plan_path")" || { echo "Supabase CLI identity mismatch" >&2; exit 1; }

mkdir -p deployment-audit
cp "$plan_path" deployment-audit/plan.json
if test "$(jq -r '.runtimeDeploymentRequired' "$plan_path")" != "true"; then
  jq '{
    result:"NO_RUNTIME_DEPLOY",
    reason:"BOUND_RUNTIME_SCOPE_UNCHANGED",
    canonicalMainSha,
    planHash,
    supabaseCliVersion,
    functions:[.functions[]|{slug,sourceSetHash,configHash,verifyJwt}],
    migrations
  }' "$plan_path" > deployment-audit/result.json
  exit 0
fi
test -n "${SUPABASE_ACCESS_TOKEN:-}" || { echo "SUPABASE_ACCESS_TOKEN required" >&2; exit 1; }

supabase functions list --project-ref hjgcrrzfjchzqoegcywn --output json > deployment-audit/functions-before.json

# Every preserved Function keeps its canonical source-bound gateway mode.
# JWT-off transports still need their explicit false receipt and matching plan;
# this never changes live authentication or grants an anonymous execution path.
jq -e --slurpfile live deployment-audit/functions-before.json '
  . as $plan |
  ((.codeOnlyDeliveryScope.existingFunctionReceipt.functions // .isolatedResearchScope.existingFunctionReceipt.functions // [])
   + (.codeOnlyDeliveryScope.decisionFunctionReceipt.functions // .isolatedResearchScope.decisionFunctionReceipt.functions // [])
   + (.codeOnlyDeliveryScope.researchWorkerReceipt.functions // .isolatedResearchScope.researchWorkerReceipt.functions // [])
   + (.codeOnlyDeliveryScope.preservedProductFunctionReceipt.functions // .isolatedResearchScope.preservedProductFunctionReceipt.functions // [])
   + [.isolatedResearchScope.preservedFunctionReceipts[]?.functions[]?]) |
  all(. as $bound |
    ($bound.bundleHash | type == "string" and test("^[a-f0-9]{64}$")) and
    any($plan.functions[]; . as $expected |
      .slug == $bound.slug and .deploy == false and (.verifyJwt | type) == "boolean" and
      (if ($bound | has("verifyJwt")) then $bound.verifyJwt == $expected.verifyJwt else $expected.verifyJwt == true end) and
      any($live[0][]; .slug == $bound.slug and .status == "ACTIVE" and
        .verify_jwt == $expected.verifyJwt and (.version | type) == "number" and
        .version >= $bound.version and .ezbr_sha256 == $bound.bundleHash)
    )
  )
' "$plan_path" >/dev/null || { echo "preserved Function identity or gateway mode mismatch" >&2; exit 1; }

if test "$(jq -r '.authConfig.deploy // false' "$plan_path")" = "true"; then
  node scripts/deployment/apply-supabase-auth-config.mjs \
    --plan "$plan_path" \
    --audit deployment-audit/auth-config.json
fi

mapfile -t planned_migrations < <(jq -r '(.pendingMigrations // .migrations)[].path' "$plan_path")
if test "${#planned_migrations[@]}" -gt 0; then
  if test "$(jq -r '.pendingMigrations | length' "$plan_path")" = "13"; then
    supabase link --project-ref hjgcrrzfjchzqoegcywn >/dev/null
    supabase migration list --linked > deployment-audit/migrations-already-applied.txt
    node scripts/deployment/verify-already-applied-product-migrations.mjs \
      --plan "$plan_path" --listing deployment-audit/migrations-already-applied.txt \
      > deployment-audit/migrations-preapplied-verification.json
  else
  scoped_workdir=""
  if jq -e '.isolatedResearchScope != null or .isolatedVoltaScope != null' "$plan_path" >/dev/null; then
    scoped_workdir="$(mktemp -d)"
    node scripts/deployment/isolated-research-migration.mjs "$plan_path" "$scoped_workdir"
    trap 'rm -rf "$scoped_workdir"' EXIT
  fi
  migration_cli=(supabase)
  if test -n "$scoped_workdir"; then migration_cli+=(--workdir "$scoped_workdir"); fi
  "${migration_cli[@]}" link --project-ref hjgcrrzfjchzqoegcywn
  if jq -e '.productPreappliedImport != null' "$plan_path" >/dev/null; then
    node scripts/deployment/verify-preapplied-product-ledger.mjs "$plan_path" deployment-audit/product-preapplied-ledger.json
  fi
  node scripts/deployment/preapplied-admin-ledger.mjs "$plan_path" "$scoped_workdir"
  mapfile -t migration_push_flags < <(jq -r '.migrationPushFlags[]?' "$plan_path")
  "${migration_cli[@]}" db push --dry-run "${migration_push_flags[@]}" 2>&1 | tee deployment-audit/migration-dry-run.txt
    node scripts/deployment/verify-supabase-migration-dry-run.mjs "$plan_path" deployment-audit/migration-dry-run.txt
    "${migration_cli[@]}" db push --yes "${migration_push_flags[@]}" 2>&1 | tee deployment-audit/migration-apply.txt
  fi
fi

mapfile -t functions < <(jq -r '.functions[] | select(.deploy) | .slug' "$plan_path")
for slug in "${functions[@]}"; do
  verify_jwt="$(jq -r --arg slug "$slug" '.functions[] | select(.slug==$slug) | .verifyJwt' "$plan_path")"
  args=(functions deploy "$slug" --project-ref hjgcrrzfjchzqoegcywn --use-api)
  if test "$slug" = "content-media" || test "$slug" = "decision-v13" || test "$slug" = "decision-engine-worker" || test "$slug" = "decision-admin-diagnostic" || test "$slug" = "safety-evaluate" || test "$slug" = "safety-image-worker" || test "$slug" = "safety-text-worker" || test "$slug" = "generate-data-export" || test "$slug" = "weather-context"; then
    test -n "${BACKYRD_PRODUCT_RELEASE_ARTIFACT_DIR:-}" || { echo "verified Product release artifact directory required" >&2; exit 1; }
    entrypoint="index.ts"
    if test "$slug" = "decision-v13"; then entrypoint="index.deploy.ts"; fi
    test -f "$BACKYRD_PRODUCT_RELEASE_ARTIFACT_DIR/bundle/supabase/functions/$slug/$entrypoint" || { echo "exact Function artifact missing: $slug" >&2; exit 1; }
    args=(--workdir "$BACKYRD_PRODUCT_RELEASE_ARTIFACT_DIR/bundle" "${args[@]}")
  fi
  if test "$verify_jwt" = "false"; then args+=(--no-verify-jwt); fi
  supabase "${args[@]}"
done

supabase functions list --project-ref hjgcrrzfjchzqoegcywn --output json > deployment-audit/functions-after.json
node scripts/deployment/verify-supabase-production-audit.mjs \
  --plan deployment-audit/plan.json \
  --before deployment-audit/functions-before.json \
  --after deployment-audit/functions-after.json \
  --output deployment-audit/result.json

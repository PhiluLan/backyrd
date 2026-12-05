import { LibrarianContractError } from "./product-luna-librarian.js";
import { ContractValidationError } from "./schema.js";

export const DECISION_FAILURE_CATEGORIES = ["TRANSPORT", "MODEL_OUTPUT", "CONTRACT", "SEMANTIC", "UNSUPPORTED", "OVERLOAD", "TIMEOUT", "SEARCH_DATA", "INTERNAL"] as const;
export type DecisionFailureCategory = typeof DECISION_FAILURE_CATEGORIES[number];
export type DecisionFailureCause = { category: DecisionFailureCategory; reason: string; providerStatus: number | null; location?: string | null };
export type DecisionFailureReport = DecisionFailureCause & { referenceId: string };
export type NuknukFailureDiagnostic = DecisionFailureReport & { version: 1; code: string; model: string | null; profile: "r10" | "r12"; weightsHash: string | null };

// Literal machine vocabulary only. Never forward Error.message, path, body or cause.
// Unknown future validators deliberately become validation_unknown until reviewed.
const librarianReasons = new Set<string>([
  'ambiguous_negated_prerequisite',
  'binding_reference_invalid',
  'brought_consumption_is_permission_not_supply',
  'companion_must_be_context',
  'condition_invalid',
  'condition_self_reference',
  'condition_unbound',
  'context_role_must_be_context',
  'count_unit_invalid',
  'cyclic_payload',
  'date_invalid',
  'duplicate_id',
  'duplicate_reference',
  'empty_instructions',
  'empty_meaning',
  'expression_nodes_exceeded',
  'group_cycle',
  'identical_condition_branches',
  'non_group_members',
  'non_json_payload',
  'payload_limit',
  'reference_invalid',
  'source_echo_must_be_context',
  'timezone_invalid',
  'uncertainty_reference_invalid',
  'unknown_distance_reference',
  'unknown_entity',
  'unknown_fact',
  'version_mismatch',
  'weather_role_required',
]);
const meaningReasons = new Set<string>([
  'nuknuk_adapter_path_invalid',
  'nuknuk_clarification_invalid',
  'nuknuk_compact_output_invalid',
  'nuknuk_compact_schema_invalid',
  'nuknuk_compact_single_activity_has_references',
  'nuknuk_dialogue_additions_invalid',
  'nuknuk_dialogue_bound_removal',
  'nuknuk_dialogue_change_invalid',
  'nuknuk_dialogue_changes_invalid',
  'nuknuk_dialogue_family_changed',
  'nuknuk_dialogue_family_removed',
  'nuknuk_dialogue_reference_missing',
  'nuknuk_dialogue_removal_without_answer',
  'nuknuk_dialogue_replacement_id_mismatch',
  'nuknuk_dialogue_replacement_without_removal',
  'nuknuk_dialogue_retained_timing_changed',
  'nuknuk_dialogue_schema_invalid',
  'nuknuk_dialogue_unknown_removal',
  'nuknuk_duplicate_missing_dimension',
  'nuknuk_explicit_food_exclusion_inverted',
  'nuknuk_local_provider_failed',
  'nuknuk_local_service_unavailable',
  'nuknuk_meaning_contract_failed',
  'nuknuk_model_identity_mismatch',
  'nuknuk_output_budget_invalid',
  'nuknuk_output_invalid',
  'nuknuk_pinned_model_required',
  'nuknuk_quote_not_in_query',
  'nuknuk_r10_reference_missing',
  'nuknuk_r12_intent_fields_invalid',
  'nuknuk_r12_intent_invalid',
  'nuknuk_r12_intent_parameter_invalid',
  'nuknuk_r12_output_invalid',
  'nuknuk_r12_visit_fact_invalid',
  'nuknuk_reference_input_invalid',
  'nuknuk_response_incomplete',
  'nuknuk_response_invalid',
  'nuknuk_response_not_json',
  'nuknuk_source_activity_exclusion_misscoped',
  'nuknuk_source_age_not_retained',
  'nuknuk_source_budget_contradicted',
  'nuknuk_source_companion_not_retained',
  'nuknuk_temporal_competing_calendar_facts',
  'nuknuk_temporal_competing_relative_intents',
  'nuknuk_temporal_explicit_identifiers_required',
  'nuknuk_temporal_identifier_collision',
  'nuknuk_temporal_intent_fact_missing',
  'nuknuk_temporal_intent_invalid',
  'nuknuk_temporal_logic_too_deep',
  'nuknuk_temporal_output_invalid',
  'nuknuk_temporal_reference_invalid',
  'nuknuk_temporal_too_many_intents',
  'product_luna_explicit_age_not_retained',
  'product_luna_explicit_budget_not_retained',
  'product_luna_explicit_budget_scope_not_retained',
  'product_luna_explicit_count_not_retained',
  'product_luna_explicit_date_not_retained',
  'product_luna_explicit_daypart_not_retained',
]);
const runtimeReasons = new Set<string>([
  'librarian_decision_proof_branches_missing',
  'librarian_matching_request_hash_mismatch',
  'librarian_meaning_registry_context_or_numeric_boundary',
  'librarian_meaning_registry_duplicate',
  'librarian_meaning_registry_hash_mismatch',
  'librarian_meaning_registry_label_required',
  'librarian_meaning_registry_nontext_family',
  'librarian_meaning_registry_not_accepted',
  'librarian_meaning_registry_property_unknown',
  'librarian_provider_authority_invalid',
  'librarian_provider_identity_invalid',
  'product_ai_intent_aborted',
  'product_ai_intent_actor_unbound',
  'product_ai_intent_allowlist_invalid',
  'product_ai_intent_cache_invalid',
  'product_ai_intent_cache_unavailable',
  'product_ai_intent_configuration_invalid',
  'product_ai_intent_provider_unavailable',
  'product_ai_intent_request_boundary_invalid',
  'product_ai_intent_response_incomplete',
  'product_ai_intent_response_invalid',
  'product_ai_intent_result_invalid',
  'product_clarification_invalid',
  'product_context_location_authority_mismatch',
  'product_decision_evaluation_authority_invalid',
  'product_decision_interaction_candidate_authority_invalid',
  'product_decision_interaction_candidate_not_presented',
  'product_decision_learning_port_version_invalid',
  'product_decision_learning_projection_became_neutral',
  'product_decision_location_binding_invalid',
  'product_decision_presentation_binding_invalid',
  'product_decision_presentation_missing',
  'product_decision_projection_binding_invalid',
  'product_decision_projection_subject_invalid',
  'product_decision_recursive_integrity_mismatch',
  'product_decision_response_budget_exceeded',
  'product_decision_user_authority_forbidden',
  'product_evaluation_actor_unbound',
  'product_event_binding_invalid',
  'product_event_catalog_invalid',
  'product_event_image_path_invalid',
  'product_event_learning_not_supported',
  'product_event_meaning_required',
  'product_idempotency_actor_unbound',
  'product_idempotency_created_hash_mismatch',
  'product_idempotency_replay_hash_mismatch',
  'product_idempotency_replay_invalid',
  'product_idempotency_replay_binding_invalid',
  'product_idempotency_replay_eligibility_changed',
  'product_idempotency_result_invalid',
  'product_idempotency_store_unavailable',
  'product_result_lookup_unavailable',
  'product_interaction_actor_unbound',
  'product_interaction_authority_invalid',
  'product_interaction_authority_unavailable',
  'product_interpretation_actor_unbound',
  'product_interpretation_composition_ambiguous',
  'product_learning_actor_unbound',
  'product_learning_authority_unavailable',
  'product_learning_receipt_invalid',
  'product_learning_record_hash_invalid',
  'product_learning_store_unavailable',
  'product_librarian_city_binding_invalid',
  'product_librarian_explicit_city_mismatch',
  'product_librarian_meaning_required',
  'product_librarian_multiple_cities_unavailable',
  'product_librarian_source_binding_invalid',
  'product_luna_aborted',
  'product_luna_configuration_invalid',
  'product_luna_correction_changed_meaning',
  'product_luna_explicit_age_not_retained',
  'product_luna_explicit_budget_not_retained',
  'product_luna_explicit_budget_scope_not_retained',
  'product_luna_explicit_count_not_retained',
  'product_luna_explicit_date_not_retained',
  'product_luna_explicit_daypart_not_retained',
  'product_luna_meaning_invalid',
  'product_luna_provider_unavailable',
  'product_luna_response_incomplete',
  'product_luna_response_invalid',
  'product_luna_response_refused',
  'product_luna_understanding_unresolved',
  'product_nuknuk_configuration_invalid',
  'product_production_bounds_invalid',
  'product_production_control_generation_invalid',
  'product_production_evaluation_provider_invalid',
  'product_production_idempotency_key_invalid',
  'product_production_interaction_provider_invalid',
  'product_production_key_identity_invalid',
  'product_production_learning_port_invalid',
  'product_production_rate_limit_key_invalid',
  'product_production_rate_limits_invalid',
  'product_projection_actor_unbound',
  'product_projection_result_invalid',
  'product_projection_store_unavailable',
  'product_query_constraint_invalid',
  'product_query_preference_invalid',
  'product_rate_limit_actor_unbound',
  'product_rate_limit_result_invalid',
  'product_rate_limit_store_unavailable',
  'product_runtime_aborted',
  'product_runtime_context_aborted',
  'product_runtime_context_invalid',
  'product_runtime_context_prefetch_binding_invalid',
  'product_runtime_context_transport_failed',
  'product_runtime_context_unavailable',
  'product_runtime_control_denied',
  'product_runtime_control_invalid',
  'product_runtime_control_unavailable',
  'product_runtime_region_invalid',
  'product_target_area_invalid',
  'product_target_area_required',
  'product_world_binding_invalid',
  'product_world_binding_rows_invalid',
  'product_world_candidate_set_invalid',
  'product_world_conflict_invalid',
  'product_world_current_state_validity_unverified',
  'product_world_fact_key_invalid',
  'product_world_fact_not_authorized',
  'product_world_fact_not_current_verified',
  'product_world_fact_provenance_invalid',
  'product_world_fact_resolution_mismatch',
  'product_world_fact_scope_or_duplicate',
  'product_world_fact_validity_invalid',
  'product_world_identity_name_unavailable',
  'product_world_locality_invalid',
  'product_world_manifest_binding_invalid',
  'product_world_nonknowledge_invalid',
  'product_world_nonknowledge_unbound',
  'product_world_previous_registry_value_invalid',
  'product_world_resolver_identity_invalid',
  'product_world_resolver_time_invalid',
  'product_world_snapshot_duplicate',
  'product_world_spot_binding_invalid',
  'product_world_unknown_invalid',
  'product_world_use_case_authorization_invalid',
]);
const otherReasons = new Set<string>([
  'capacity_exceeded',
  'nuknuk_endpoint_configuration_missing',
  'nuknuk_api_key_configuration_missing',
  'nuknuk_model_configuration_missing',
  'choice_invalid',
  'content_missing',
  'deadline_exceeded',
  'dialogue_profile_unsupported',
  'dialogue_route_invalid',
  'meaning_not_executable',
  'model_identity_mismatch',
  'model_json_invalid',
  'model_refusal',
  'operation_unknown',
  'output_incomplete',
  'provider_http',
  'provider_network',
  'provider_timeout',
  'rate_limited',
  'response_body_missing',
  'response_json_invalid',
  'response_too_large',
  'response_utf8_invalid',
  'schema_invalid',
  'unsupported_capability',
  'validation_unknown',
]);

const meaningIssues = new Set(["CONCEPT_FAMILY_MISMATCH", "DIET_CONTEXT_NOT_EXECUTABLE", "FIELD_NAME_AS_VALUE", "UNKNOWN_AGE_PLACEHOLDER", "REDUNDANT_EXTENSION"]);
export class NuknukMeaningContractError extends Error {
  constructor(readonly issueCode: string) { super("nuknuk_meaning_contract_failed"); }
}
const schemaPaths = /^\$(?:\.(?:meaning|facts|entities|bindings|extensions|uncertainties|logic|weatherConditions|source|reference|now|timezone|contractVersion|output|id|key|value|modality|basis|subjectIds|kind|label|members|date|time|operator|amount|currency|scope|includes|measurementScope|unit|phase|children|factId|role)|\[\d{1,4}\]){0,14}$/;
const schemaReasons = new Set(["schema_invalid", "schema_expected_type", "schema_required_field", "schema_unknown_field", "schema_union_mismatch", "schema_invalid_format", "schema_range", "schema_literal", "schema_enum"]);
const unsupportedReasons = new Set(["unsupported_food_trace_verification", "unsupported_food_ingredient_verification", "unsupported_booking_scope", "unsupported_outdoor_component_scope"]);

export function validationFailure(error: unknown): DecisionFailureCause {
  if (error instanceof NuknukMeaningContractError && meaningIssues.has(error.issueCode)) return { category: "SEMANTIC", reason: `meaning_${error.issueCode.toLowerCase()}`, providerStatus: null };
  if (error instanceof SyntaxError) return { category: "MODEL_OUTPUT", reason: "model_json_invalid", providerStatus: null };
  if (error instanceof LibrarianContractError && librarianReasons.has(error.code)) return { category: "CONTRACT", reason: error.code, providerStatus: null, location: schemaPaths.test(error.path) ? error.path : null };
  if (error instanceof ContractValidationError) {
    const rule = error.message.slice(error.path.length + 2);
    const reason = rule.startsWith("no union variant matched") ? "schema_union_mismatch" : rule === "required field missing" ? "schema_required_field"
      : rule === "unknown field" ? "schema_unknown_field" : rule === "invalid format" ? "schema_invalid_format"
        : /^(minimum|maximum)/.test(rule) ? "schema_range" : rule.startsWith("expected one of") ? "schema_enum"
          : /^expected (?:string|finite number|integer|boolean|array|object)$/.test(rule) ? "schema_expected_type"
            : rule.startsWith("expected ") ? "schema_literal" : "schema_invalid";
    return { category: "CONTRACT", reason, providerStatus: null, location: schemaPaths.test(error.path) ? error.path : null };
  }
  if (error instanceof Error && meaningReasons.has(error.message)) return {
    category: /source_|explicit_|exclusion_inverted|quote_not_in_query/.test(error.message) ? "SEMANTIC" : "CONTRACT",
    reason: error.message, providerStatus: null,
  };
  return { category: "INTERNAL", reason: "validation_unknown", providerStatus: null };
}

export function runtimeFailure(error: unknown, code: string, stage: string): DecisionFailureCause {
  const missing = error instanceof Error ? /^(?:decision_vnext|diagnostic)_configuration_missing:BACKYRD_NUKNUK_(ENDPOINT|API_KEY|MODEL)$/.exec(error.message) : null;
  if (missing) return { category: "INTERNAL", reason: `nuknuk_${missing[1]!.toLowerCase()}_configuration_missing`, providerStatus: null };
  if (code === "REQUEST_TIMEOUT") return { category: "TIMEOUT", reason: "deadline_exceeded", providerStatus: null };
  if (code === "RATE_LIMITED" || code === "DECISION_NUKNUK_BUSY") return { category: "OVERLOAD", reason: code === "RATE_LIMITED" ? "rate_limited" : "capacity_exceeded", providerStatus: null };
  if (stage === "EVALUATION" && (error instanceof LibrarianContractError || error instanceof ContractValidationError)) return { ...validationFailure(error), category: "SEARCH_DATA" };
  return { category: stage === "EVALUATION" ? "SEARCH_DATA" : "INTERNAL",
    reason: error instanceof Error && (runtimeReasons.has(error.message) || meaningReasons.has(error.message)) ? error.message : "operation_unknown", providerStatus: null };
}

export function safeFailureCause(cause: DecisionFailureCause): DecisionFailureCause {
  return { category: DECISION_FAILURE_CATEGORIES.includes(cause.category) ? cause.category : "INTERNAL",
    reason: [librarianReasons,meaningReasons,runtimeReasons,otherReasons,schemaReasons,unsupportedReasons].some(set => set.has(cause.reason)) || [...meaningIssues].some(code => `meaning_${code.toLowerCase()}` === cause.reason) ? cause.reason : "validation_unknown",
    location: typeof cause.location === "string" && schemaPaths.test(cause.location) ? cause.location : null,
    providerStatus: Number.isInteger(cause.providerStatus) && cause.providerStatus! >= 400 && cause.providerStatus! <= 599 ? cause.providerStatus : null };
}

export function nuknukFailureDiagnostic(report: DecisionFailureReport, code: string, identity: { model: string; profile: "r10" | "r12"; weightsHash?: string }): NuknukFailureDiagnostic {
  const publicCodes = new Set(["DECISION_UNAVAILABLE", "DECISION_NUKNUK_UNRESOLVED", "DECISION_NUKNUK_BUSY", "DECISION_NUKNUK_OUTPUT_INVALID", "DECISION_NUKNUK_MEANING_INVALID", "DECISION_UNSUPPORTED_CAPABILITY", "REQUEST_TIMEOUT", "RATE_LIMITED", "IDEMPOTENCY_CONFLICT"]);
  return { version: 1, ...safeFailureCause(report), referenceId: report.referenceId,
    code: publicCodes.has(code) ? code : "DECISION_UNAVAILABLE",
    model: /^[A-Za-z0-9_.:-]{1,128}$/.test(identity.model) ? identity.model : null,
    profile: identity.profile,
    weightsHash: identity.weightsHash && /^[a-f0-9]{64}$/.test(identity.weightsHash) ? identity.weightsHash : null };
}

/** Safe envelope for an already authenticated Admin diagnostic, not a Product result. */
export class DecisionDiagnosticFailure extends Error {
  constructor(readonly stage: "INTERPRETATION" | "EVALUATION" | "RESPONSE_BUILD" | "FINAL_OUTPUT", readonly diagnostic: NuknukFailureDiagnostic, readonly status: number) {
    super("diagnostic_failed");
  }
}

// Versioned projection of the Mobile response. Used by the actual renderer and
// frozen into its server-side feedback snapshot; never re-ranks candidates.
export const MOBILE_DECISION_FEEDBACK_PROJECTION_VERSION = 'backyrd.mobile-feedback-projection@1';
const provisionalVisitReasons = new Set([
  'librarian-dinner-cuisine-unconfirmed', 'librarian-provisional-visit',
  'librarian-confirmed-weather-branch', 'librarian-departure-time-unconfirmed', 'librarian-pizza-budget-unconfirmed',
]);
export function isProvisionalMobileVisitReason(code) { return provisionalVisitReasons.has(code); }
export function projectMobileDecisionCandidatesV1(response) {
  const ranked = response.candidates.filter(candidate => candidate.rank !== null && !candidate.contextualReject);
  if (ranked.some((candidate, index) => index > 0 && candidate.rank <= ranked[index - 1].rank)) throw Error('wohin_server_ranking_invalid');
  if (ranked.length > 0 && ranked[0].spotId !== response.primaryCandidateId) throw Error('wohin_primary_binding_invalid');
  if (ranked.length === 0 && response.primaryCandidateId !== null) throw Error('wohin_primary_binding_invalid');
  if (ranked.length) return ranked.slice(0, 5);
  return response.candidates.filter(candidate => candidate.tier === 'UNCONFIRMED_FALLBACK'
    && !candidate.contextualReject && candidate.actualAvailability !== 'closed' && !candidate.failedHardConstraints.length
    && candidate.reasons.some(reason => provisionalVisitReasons.has(reason.code)
      || Boolean(response.clarification) && reason.code === 'librarian-provisional-nearby')).slice(0, 5);
}

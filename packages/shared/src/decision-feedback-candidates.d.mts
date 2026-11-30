export declare const MOBILE_DECISION_FEEDBACK_PROJECTION_VERSION: 'backyrd.mobile-feedback-projection@1';
export declare function isProvisionalMobileVisitReason(code: string): boolean;
interface ProjectionCandidate {
  spotId: string; rank: number | null; contextualReject: boolean; tier: string;
  actualAvailability: string; failedHardConstraints: readonly string[]; reasons: readonly { code: string }[];
}
export declare function projectMobileDecisionCandidatesV1<T extends ProjectionCandidate>(response: {
  candidates: readonly T[]; primaryCandidateId: string | null; clarification?: string;
}): T[];

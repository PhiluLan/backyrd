import { supabase } from "./supabase";
import { parseReviewPublication, UNKNOWN_REVIEW_PUBLICATION, type ReviewPublication } from "../../packages/shared/src/review-publication";
export async function getReviewPublication(reviewId: string): Promise<ReviewPublication> {
  try {
    const { data, error } = await supabase.rpc("safety_review_publication_status_v1", { p_review_id: reviewId });
    return error ? UNKNOWN_REVIEW_PUBLICATION : parseReviewPublication(data, reviewId);
  } catch { return UNKNOWN_REVIEW_PUBLICATION; }
}

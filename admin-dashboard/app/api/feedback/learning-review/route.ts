import { authorizeAdminRequest } from '@/lib/server/adminAuthorization';
import { validateBetaFeedbackPackage } from '../../../../../packages/decision-vnext-core/dist/beta-feedback-learning.js';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  const authorization = await authorizeAdminRequest(request);
  const headers = { 'cache-control': 'no-store' };
  if (!authorization.ok) return Response.json({ error: authorization.error }, { status: authorization.status, headers });
  try {
    const body = await request.text();
    if (body.length > 70000) return Response.json({ error: 'feedback_review_too_large' }, { status: 413, headers });
    const input: unknown = JSON.parse(body);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('feedback_review_invalid');
    const v = input as Record<string, unknown>;
    if (typeof v.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(v.id)
      || typeof v.revision !== 'number' || !Number.isSafeInteger(v.revision) || v.revision < 0
      || typeof v.disposition !== 'string' || !['pending', 'approved', 'rejected', 'ambiguous', 'changed_intent'].includes(v.disposition)
      || typeof v.note !== 'string' || !v.note.trim() || v.note.length > 2000) throw Error('feedback_review_invalid');
    const trainingPackage = v.disposition === 'approved' ? validateBetaFeedbackPackage(v.package)
      : v.disposition === 'pending' && v.package && typeof v.package === 'object' && !Array.isArray(v.package) ? v.package : null;
    const { data, error } = await authorization.client.rpc('admin_review_product_feedback_learning_v1', {
      p_id: v.id, p_expected_revision: v.revision, p_disposition: v.disposition,
      p_package: trainingPackage, p_note: v.note.trim(),
    });
    if (error) return Response.json({ error: error.code === '40001' ? 'feedback_revision_conflict' : 'feedback_review_denied' }, { status: error.code === '40001' ? 409 : 422, headers });
    return Response.json({ revision: data }, { headers });
  } catch { return Response.json({ error: 'feedback_package_invalid' }, { status: 422, headers }); }
}

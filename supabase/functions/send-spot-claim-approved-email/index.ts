import { ownerApprovalEmail } from "./email.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { consumeLaunchCostBoundary } from "../_shared/launch-cost-boundary.ts";

type Env = {
  SUPABASE_URL: string;
  BACKYRD_SERVICE_ROLE_KEY: string;
  RESEND_API_KEY: string;
  CLAIM_FROM_EMAIL: string;
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function getEnv(): Env {
  const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
  const BACKYRD_SERVICE_ROLE_KEY = Deno.env.get("BACKYRD_SERVICE_ROLE_KEY");
  const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
  const CLAIM_FROM_EMAIL =
    Deno.env.get("CLAIM_FROM_EMAIL") || "backyrd <claims@backyrd.ch>";

  if (!SUPABASE_URL) throw new Error("Missing SUPABASE_URL");
  if (!BACKYRD_SERVICE_ROLE_KEY) throw new Error("Missing BACKYRD_SERVICE_ROLE_KEY");
  if (!RESEND_API_KEY) throw new Error("Missing RESEND_API_KEY");

  return {
    SUPABASE_URL,
    BACKYRD_SERVICE_ROLE_KEY,
    RESEND_API_KEY,
    CLAIM_FROM_EMAIL,
  };
}

async function rest<T>(
  env: Env,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: env.BACKYRD_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.BACKYRD_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });

  const text = await response.text();

  if (!response.ok) {
    throw new Error(`supabase_rest_failed:${response.status}:${text}`);
  }

  return text ? (JSON.parse(text) as T) : ([] as T);
}

async function getUserFromJwt(env: Env, userJwt: string) {
  const response = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: env.BACKYRD_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${userJwt}`,
    },
  });

  const text = await response.text();

  if (!response.ok) {
    throw new Error(`auth_user_failed:${response.status}:${text}`);
  }

  return JSON.parse(text) as { id: string; email?: string };
}

async function assertAdmin(env: Env, userJwt: string) {
  const user = await getUserFromJwt(env, userJwt);

  const rows = await rest<Array<{ is_admin: boolean }>>(
    env,
    `profiles?id=eq.${encodeURIComponent(user.id)}&select=is_admin&limit=1`,
  );

  if (!rows[0]?.is_admin) {
    throw new Error("admin_required");
  }

  return user;
}

async function sendEmail(env: Env, params: {
  to: string;
  spotId: string;
  spotName: string;
  claimantName?: string | null;
}) {
  const email = ownerApprovalEmail(params);

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.CLAIM_FROM_EMAIL,
      to: params.to,
      subject: email.subject,
      html: email.html,
      text: email.text,
    }),
    signal: AbortSignal.timeout(10_000),
  });

  const text = await response.text();

  if (!response.ok) {
    throw new Error(`resend_failed:${response.status}:${text}`);
  }

  return text ? JSON.parse(text) : {};
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (request.method !== "POST") {
    return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
  }

  try {
    const env = getEnv();
    const authHeader = request.headers.get("authorization") ?? "";
    const userJwt = authHeader.replace(/^Bearer\s+/i, "").trim();

    if (!userJwt) {
      return jsonResponse({ ok: false, error: "missing_authorization" }, 401);
    }

    const actor = await assertAdmin(env, userJwt);
    const service = createClient(env.SUPABASE_URL, env.BACKYRD_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const boundary = await consumeLaunchCostBoundary(service, {
      operation: "claim_approved_email",
      subjectKey: actor.id,
      subjectMinute: 10,
      subjectDay: 100,
      globalMinute: 20,
      globalDay: 200,
    });
    if (!boundary.allowed) {
      return jsonResponse(
        { ok: false, error: boundary.reason === "LIMITED" ? "claim_approved_email_rate_limited" : "claim_approved_email_unavailable" },
        boundary.reason === "LIMITED" ? 429 : 503,
      );
    }

    const body = await request.json().catch(() => ({}));
    const claimId = Number(body.claimId);

    if (!Number.isFinite(claimId)) {
      return jsonResponse({ ok: false, error: "claim_id_required" }, 400);
    }

    const claims = await rest<Array<{
      id: number;
      status: string;
      business_email: string | null;
      claimant_name: string | null;
      spot_id: string;
    }>>(
      env,
      `spot_claims?id=eq.${claimId}&select=id,status,business_email,claimant_name,spot_id&limit=1`,
    );

    const claim = claims[0];

    if (!claim) {
      return jsonResponse({ ok: false, error: "claim_not_found" }, 404);
    }

    if (claim.status !== "approved") {
      return jsonResponse({ ok: false, error: "claim_not_approved" }, 409);
    }

    if (!claim.business_email) {
      return jsonResponse({ ok: false, error: "business_email_missing" }, 409);
    }

    const spots = await rest<Array<{ name: string }>>(
      env,
      `spots?id=eq.${encodeURIComponent(claim.spot_id)}&select=name&limit=1`,
    );

    const spotName = spots[0]?.name ?? "dein Spot";

    await sendEmail(env, {
      to: claim.business_email,
      spotId: claim.spot_id,
      spotName,
      claimantName: claim.claimant_name,
    });

    return jsonResponse({
      ok: true,
      message: "spot_claim_approval_email_sent",
      claimId,
      businessEmail: claim.business_email,
    });
  } catch (err) {
    return jsonResponse(
      {
        ok: false,
        error: "approval_email_failed",
        message: err instanceof Error ? err.message : String(err),
      },
      500,
    );
  }
});

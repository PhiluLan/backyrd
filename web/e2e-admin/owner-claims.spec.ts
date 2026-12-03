import { test, expect, type Page } from "@playwright/test";
const id = "41000000-0000-4000-8000-000000000001",
  userId = "41000000-0000-4000-8000-000000000099";
async function setup(page: Page) {
  const user = {
    id: userId,
    aud: "authenticated",
    role: "authenticated",
    email: "admin@fixture.invalid",
    app_metadata: {},
    user_metadata: {},
  };
  const encode = (v: unknown) =>
      Buffer.from(JSON.stringify(v)).toString("base64url"),
    exp = Math.floor(Date.now() / 1000) + 3600;
  await page.addInitScript(
    (s) => localStorage.setItem("sb-127-auth-token", JSON.stringify(s)),
    {
      access_token: `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: userId, role: "authenticated", exp })}.fixture`,
      refresh_token: "fixture",
      expires_at: exp,
      expires_in: 3600,
      token_type: "bearer",
      user,
    },
  );
  await page.route("**/auth/v1/user", (r) => r.fulfill({ json: user }));
  await page.route("**/rest/v1/rpc/admin_is_admin_v1", (r) =>
    r.fulfill({ json: true }),
  );
  await page.route("**/rest/v1/rpc/admin_list_product_feedback_v2", (r) =>
    r.fulfill({ status: 503, json: {} }),
  );
  let status = "pending",
    emailFails = true;
  const writes: Record<string, unknown>[] = [];
  let emails = 0;
  await page.route("**/rest/v1/rpc/get_spot_claim_queue_v2", (r) => {
    const filter = r.request().postDataJSON().p_status;
    const base = {
      spot_id: id,
      spot_city: "Basel",
      spot_address: "Beispielweg 1",
      user_id: userId,
      claimant_name: "Beispiel Person",
      claimant_role: "Inhaberin",
      business_email: "info@beispiel.ch",
      business_domain: "beispiel.ch",
      domain_match_score: 0.8,
      domain_match_reason: "fixture_match",
      note: "Bitte unseren neuen Zugang prüfen.",
      submitted_at: "2026-12-03T09:00:00Z",
      created_at: "2026-12-03T09:00:00Z",
    };
    return r.fulfill({
      json: [
        {
          ...base,
          claim_id: 1,
          claim_status: status,
          spot_name: "Beispielbetrieb",
          email_verified_at: "2026-12-03T09:00:00Z",
        },
        {
          ...base,
          claim_id: 2,
          claim_status: "pending",
          spot_name: "Noch unbestätigt",
          email_verified_at: null,
        },
      ].filter((c) => !filter || c.claim_status === filter),
    });
  });
  await page.route("**/rest/v1/rpc/decide_spot_claim_v2", (r) => {
    const body = r.request().postDataJSON();
    writes.push(body);
    status = body.p_decision;
    return r.fulfill({
      json: [{ ok: true, status, claim_id: 1, spot_id: id, user_id: userId }],
    });
  });
  await page.route("**/rest/v1/rpc/revoke_spot_operator_access_v1", (r) => {
    writes.push(r.request().postDataJSON());
    status = "revoked";
    return r.fulfill({
      json: [{ ok: true, status, claim_id: 1, spot_id: id, user_id: userId }],
    });
  });
  await page.route("**/functions/v1/send-spot-claim-approved-email", (r) => {
    emails++;
    const failed = emailFails;
    emailFails = false;
    return failed
      ? r.fulfill({ status: 503, json: { ok: false, error: "fixture" } })
      : r.fulfill({ json: { ok: true } });
  });
  return { writes, emails: () => emails };
}
for (const width of [390, 1280])
  test(`Owner-Freigabe, ehrlicher Mailfehler und Wiederholung bei ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    const fixture = await setup(page);
    await page.goto("/claims");
    await expect(
      page.getByRole("heading", { name: "Owner-Anfragen", exact: true }),
    ).toBeVisible();
    const unverified = page
      .locator(".admin-owner-request-list>article")
      .filter({
        has: page.getByRole("heading", {
          name: "Noch unbestätigt",
          exact: true,
        }),
      });
    await expect(
      unverified.getByRole("button", { name: "Zugang freigeben", exact: true }),
    ).toBeDisabled();
    await expect(
      unverified.getByRole("button", { name: "Anfrage ablehnen", exact: true }),
    ).toBeDisabled();
    await page.screenshot({
      path: info.outputPath(`owner-admin-queue-${width}.png`),
      fullPage: true,
    });
    const verified = page.locator(".admin-owner-request-list>article").filter({
      has: page.getByRole("heading", {
        name: "Beispielbetrieb",
        exact: true,
      }),
    });
    await verified
      .getByRole("button", { name: "Zugang freigeben", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.screenshot({
      path: info.outputPath(`owner-admin-decision-${width}.png`),
    });
    await dialog
      .getByRole("button", { name: "Zugang jetzt freigeben", exact: true })
      .click();
    await expect(
      page.getByRole("status", { name: "Ergebnis der Bearbeitung" }),
    ).toContainText(
      "Zugang freigegeben. Die Benachrichtigungs-Mail wurde noch nicht bestätigt.",
    );
    expect(fixture.writes).toHaveLength(1);
    await page
      .getByRole("button", {
        name: "Benachrichtigung für Beispielbetrieb erneut anfordern",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("status", { name: "Ergebnis der Bearbeitung" }),
    ).toContainText("Die Benachrichtigungs-Mail wurde erneut angefordert.");
    expect(fixture.writes).toHaveLength(1);
    expect(fixture.emails()).toBe(2);
    await page
      .getByRole("combobox", { name: "Bearbeitungsstand", exact: true })
      .selectOption("approved");
    await page
      .getByRole("button", { name: "Zugang beenden", exact: true })
      .click();
    await expect(
      dialog.getByRole("button", { name: "Zugang jetzt beenden", exact: true }),
    ).toBeDisabled();
    await dialog
      .getByRole("textbox", { name: /Begründung/ })
      .fill("Betrieb hat die Zuständigkeit nachvollziehbar beendet.");
    await dialog
      .getByRole("button", { name: "Zugang jetzt beenden", exact: true })
      .click();
    await expect(
      page.getByRole("status", { name: "Ergebnis der Bearbeitung" }),
    ).toContainText("Betreiberzugang beendet.");
    expect(fixture.writes).toHaveLength(2);
    expect(fixture.writes[1].p_reason).toContain("Zuständigkeit");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath(`owner-admin-${width}.png`),
      fullPage: true,
    });
  });

test("Owner-Prüfliste begrenzt die Ansicht und durchsucht alle geladenen Anfragen", async ({
  page,
}) => {
  await setup(page);
  await page.route("**/rest/v1/rpc/get_spot_claim_queue_v2", (r) =>
    r.fulfill({
      json: Array.from({ length: 13 }, (_, index) => ({
        claim_id: index + 100,
        claim_status: "pending",
        spot_id: `41000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
        spot_name: `Betrieb ${String(index + 1).padStart(2, "0")}`,
        spot_city: "Basel",
        user_id: userId,
        email_verified_at: "2026-12-03T09:00:00Z",
      })),
    }),
  );
  await page.goto("/claims");
  await expect(page.locator(".admin-owner-request-list>article")).toHaveCount(
    10,
  );
  await page
    .getByRole("navigation", { name: "Anfrageseiten" })
    .getByRole("button", { name: "Weiter", exact: true })
    .click();
  await expect(page.locator(".admin-owner-request-list>article")).toHaveCount(
    3,
  );
  await expect(
    page.getByRole("heading", { name: "Betrieb 13", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("textbox", { name: "Anfragen durchsuchen", exact: true })
    .fill("Betrieb 01");
  await expect(page.locator(".admin-owner-request-list>article")).toHaveCount(
    1,
  );
  await expect(
    page.getByRole("heading", { name: "Betrieb 01", exact: true }),
  ).toBeVisible();
});

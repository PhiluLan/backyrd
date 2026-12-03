import { ownerApprovalEmail } from "../../supabase/functions/send-spot-claim-approved-email/email";
import { expect, test, type Page } from "@playwright/test";

test("owner entry is public, discoverable, and keeps private navigation behind sign-in", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("link", { name: /Zum Owner-Bereich/ }),
  ).toHaveAttribute("href", "/owner");

  await page.goto("/owner");
  await expect(
    page.getByRole("heading", { name: /Dein Ort hat mehr zu erzählen/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Zum Owner-Bereich/ }),
  ).toHaveAttribute("href", "/login?next=%2Fowner");
  await expect(
    page.getByRole("link", { name: "Spot verbinden", exact: true }),
  ).toHaveAttribute("href", "/owner/claims");
  await expect(
    page.getByRole("navigation", { name: "Owner Navigation" }),
  ).toHaveCount(0);
});

test("owner entry fits a narrow phone screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/owner");
  await expect(
    page.getByRole("heading", { name: /Dein Ort hat mehr zu erzählen/ }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});

const spotId = "41000000-0000-4000-8000-000000000001",
  ownerId = "41000000-0000-4000-8000-000000000099";
async function ownerFixture(page: Page) {
  const user = {
    id: ownerId,
    aud: "authenticated",
    role: "authenticated",
    email: "owner@fixture.invalid",
    app_metadata: {},
    user_metadata: {},
    identities: [],
    created_at: "2026-12-01T00:00:00Z",
  };
  const encode = (value: unknown) =>
      Buffer.from(JSON.stringify(value)).toString("base64url"),
    exp = Math.floor(Date.now() / 1000) + 3600;
  const session = {
    access_token: `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: ownerId, role: "authenticated", exp })}.fixture`,
    refresh_token: "fixture",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: exp,
    user,
  };
  await page.context().addCookies([
    {
      name: "sb-127-auth-token",
      value: `base64-${encode(session)}`,
      domain: "127.0.0.1",
      path: "/",
    },
  ]);
  const state: {
    status: string | null;
    verified: boolean;
    emailVerified: boolean;
    claimsError: boolean;
    verifyError: boolean;
    sendError: boolean;
  } = {
    status: null,
    verified: false,
    emailVerified: false,
    claimsError: false,
    verifyError: false,
    sendError: false,
  };
  const writes: { path: string; body: Record<string, unknown> }[] = [],
    reads: string[] = [];
  const ownClaims = () =>
    state.status
      ? [
          {
            spot_id: spotId,
            status: state.status,
            submitted_at: "2026-12-03T10:00:00Z",
            created_at: "2026-12-03T10:00:00Z",
            email_verified_at: state.emailVerified
              ? "2026-12-03T10:00:00Z"
              : null,
            business_email: "info@beispielbetrieb.ch",
            rejection_reason:
              state.status === "rejected"
                ? "Die Zuordnung konnte nicht bestätigt werden."
                : null,
            spots: { name: "Beispielbetrieb", city: "Basel" },
          },
        ]
      : [];
  await page.route("**/auth/v1/user", (r) => r.fulfill({ json: user }));
  await page.route("**/rest/v1/rpc/get_my_consent_state_v1", (r) =>
    r.fulfill({ json: [] }),
  );
  await page.route("**/rest/v1/rpc/get_owner_spots_v1", (r) =>
    r.fulfill({
      json: state.verified
        ? [
            {
              spot_id: spotId,
              name: "Beispielbetrieb",
              city: "Basel",
              address: "Beispielweg 1",
              category_name: "Restaurant",
              status: "approved",
              website: null,
            },
          ]
        : [],
    }),
  );
  await page.route("**/rest/v1/spot_claims?**", (r) => {
    const url = new URL(r.request().url());
    reads.push(url.searchParams.get("user_id") ?? "");
    if (state.claimsError)
      return r.fulfill({
        status: 503,
        json: { message: "fixture unavailable" },
      });
    return r.fulfill({
      headers: { "content-range": state.status ? "0-0/1" : "*/0" },
      json: url.searchParams.has("spot_id")
        ? (ownClaims()[0] ?? null)
        : ownClaims(),
    });
  });
  await page.route("**/rest/v1/spots?**", (r) =>
    r.fulfill({
      json: [
        {
          id: spotId,
          name: "Beispielbetrieb",
          city: "Basel",
          address: "Beispielweg 1",
        },
      ],
    }),
  );
  await page.route("**/rest/v1/rpc/get_spot_owner_context_v1", (r) =>
    r.fulfill({
      json: [
        {
          spot_id: spotId,
          spot_name: "Beispielbetrieb",
          city: "Basel",
          is_verified_owner: state.verified,
          claim_status: state.status,
        },
      ],
    }),
  );
  await page.route("**/functions/v1/send-spot-claim-code", (r) => {
    writes.push({ path: "send", body: r.request().postDataJSON() });
    return state.sendError
      ? r.fulfill({
          status: 400,
          json: { ok: false, error: "public_email_domain_not_allowed" },
        })
      : r.fulfill({
          json: {
            ok: true,
            spotId,
            businessEmail: "info@beispielbetrieb.ch",
            expiresAt: "2026-12-03T12:00:00Z",
          },
        });
  });
  await page.route("**/rest/v1/rpc/verify_spot_claim_email_code_v1", (r) => {
    writes.push({ path: "verify", body: r.request().postDataJSON() });
    if (state.verifyError)
      return r.fulfill({ status: 400, json: { message: "invalid_code" } });
    state.status = "pending";
    state.emailVerified = true;
    return r.fulfill({
      json: [{ ok: true, status: "pending", spot_id: spotId }],
    });
  });
  await page.route("**/rest/v1/rpc/world_product_authoring_detail_v1", (r) =>
    r.fulfill({ status: 403, json: { message: "verified_owner_required" } }),
  );
  return { state, writes, reads };
}
for (const width of [390, 1280])
  test(`Owner-Weg von der Auswahl bis zur Prüfung und Freigabe bei ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    const fixture = await ownerFixture(page);
    await page.goto("/owner");
    await expect(
      page.getByRole("heading", { name: "Lass uns deinen Spot verbinden." }),
    ).toBeVisible();
    const nav = page.getByRole("navigation", {
      name: "Owner Navigation",
      exact: true,
    });
    if (width > 820)
      await expect(nav.locator("a.owner-nav-item")).toHaveCount(4);
    await page
      .getByRole("link", { name: "Spot auswählen", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Deinen Spot finden", exact: true }),
    ).toBeVisible();
    await page.getByLabel("Wie heißt dein Spot?").fill("Beispiel");
    await page
      .getByRole("link", { name: /Beispielbetrieb Beispielweg/ })
      .click();
    await expect(
      page.getByRole("heading", { name: "Wer betreibt diesen Spot?" }),
    ).toBeVisible();
    await page.getByLabel("Dein Name", { exact: true }).fill("Beispiel Person");
    await page.getByLabel("Deine Rolle im Betrieb").fill("Inhaberin");
    await page
      .getByLabel("Unternehmens-Mailadresse", { exact: true })
      .fill("info@beispielbetrieb.ch");
    await page
      .getByRole("button", { name: "Bestätigungscode anfordern", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Ein kurzer Blick in dein Postfach." }),
    ).toBeVisible();
    fixture.state.verifyError = true;
    await page.getByLabel("Bestätigungscode", { exact: true }).fill("123456");
    await page
      .getByRole("button", {
        name: "Code bestätigen & Anfrage einreichen",
        exact: true,
      })
      .click();
    await expect(
      page
        .getByRole("region", { name: "Deine Zugangsanfrage" })
        .getByRole("alert"),
    ).toContainText("Der Code stimmt noch nicht.");
    await expect(
      page.getByLabel("Bestätigungscode", { exact: true }),
    ).toHaveValue("123456");
    fixture.state.verifyError = false;
    await page
      .getByRole("button", {
        name: "Code bestätigen & Anfrage einreichen",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Danke, deine Anfrage ist angekommen.",
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Spot pflegen", exact: true }),
    ).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByRole("heading", {
        name: "Danke, deine Anfrage ist angekommen.",
      }),
    ).toBeVisible();
    await page.screenshot({
      path: info.outputPath(`owner-pending-${width}.png`),
      fullPage: true,
    });
    fixture.state.verified = true;
    fixture.state.status = "approved";
    await page
      .getByRole("button", { name: "Stand aktualisieren", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Du kannst loslegen." }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Spot pflegen", exact: true }),
    ).toHaveAttribute("href", `/owner/spots/${spotId}`);
    await page.goto("/owner");
    await expect(
      page.getByRole("heading", { name: "Beispielbetrieb wartet auf dich." }),
    ).toBeVisible();
    await page.screenshot({
      path: info.outputPath(`owner-home-${width}.png`),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    expect(fixture.reads.every((q) => q === `eq.${ownerId}`)).toBe(true);
    expect(fixture.writes.map((w) => w.path)).toEqual([
      "send",
      "verify",
      "verify",
    ]);
  });
test("Alte unbestätigte Anfrage bleibt fortsetzbar; Ablehnung und fehlende Anfragen werden nicht als leer erklärt", async ({
  page,
}) => {
  const fixture = await ownerFixture(page);
  fixture.state.status = "pending";
  await page.goto(`/owner/claims/${spotId}`);
  await expect(
    page.getByRole("heading", { name: "Wer betreibt diesen Spot?" }),
  ).toBeVisible();
  fixture.state.status = "rejected";
  await page.reload();
  await expect(
    page.getByText("Die Zuordnung konnte nicht bestätigt werden."),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Spot pflegen", exact: true }),
  ).toHaveCount(0);
  fixture.state.claimsError = true;
  await page.goto("/owner");
  await expect(
    page.getByRole("heading", {
      name: "Deine Anfragen sind gerade nicht erreichbar.",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Spot auswählen", exact: true }),
  ).toHaveCount(0);
  expect(fixture.writes).toEqual([]);
});
test("Nicht zugeordneter Spot gewährt trotz direkter Editor-URL keine Bearbeitung", async ({
  page,
}) => {
  const fixture = await ownerFixture(page);
  await page.goto(`/owner/spots/${spotId}`);
  await expect(page.locator(".wk-toast.error")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Gemeinsame Spotangaben", exact: true }),
  ).toHaveCount(0);
  expect(fixture.writes).toEqual([]);
});
test("Claim-Rückweg bleibt nach erforderlichem Login erhalten", async ({
  page,
}) => {
  await page.goto(`/owner/claims/${spotId}`);
  await expect(page).toHaveURL(
    new RegExp(`/login\\?next=%2Fowner%2Fclaims%2F${spotId}`),
  );
});
for (const width of [390, 1280])
  test(`Owner-Konto und Hilfe sind ohne Abrechnungssuche auffindbar bei ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await ownerFixture(page);
    await page.goto("/owner");
    if (width < 820) await page.locator(".owner-mobile-menu>summary").click();
    const nav = page.getByRole("navigation", {
      name: width < 820 ? "Owner Navigation mobil" : "Owner Navigation",
      exact: true,
    });
    await nav.getByRole("link", { name: "Konto & Hilfe", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Dein Konto & Hilfe", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Abrechnung öffnen", exact: true }),
    ).toHaveAttribute("href", "/owner/billing");
    await expect(
      page.getByRole("link", { name: "Team kontaktieren", exact: true }),
    ).toHaveAttribute("href", /^mailto:hello@backyrd.ch/);
    if (width < 820)
      await expect(page.locator(".owner-mobile-menu")).not.toHaveAttribute(
        "open",
        "",
      );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath(`owner-account-${width}.png`),
      fullPage: true,
    });
  });
test("Eine abgewiesene Unternehmens-Mail lässt Eingaben erhalten und öffnet noch keine Codebestätigung", async ({
  page,
}) => {
  const fixture = await ownerFixture(page);
  fixture.state.sendError = true;
  await page.goto(`/owner/claims/${spotId}`);
  await page.getByLabel("Dein Name", { exact: true }).fill("Beispiel Person");
  await page.getByLabel("Deine Rolle im Betrieb").fill("Leitung");
  await page
    .getByLabel("Unternehmens-Mailadresse", { exact: true })
    .fill("info@beispielbetrieb.ch");
  await page
    .getByRole("button", { name: "Bestätigungscode anfordern", exact: true })
    .click();
  await expect(
    page
      .getByRole("region", { name: "Deine Zugangsanfrage" })
      .getByRole("alert"),
  ).toContainText("offizielle E-Mail-Adresse");
  await expect(
    page.getByLabel("Unternehmens-Mailadresse", { exact: true }),
  ).toHaveValue("info@beispielbetrieb.ch");
  await expect(
    page.getByLabel("Bestätigungscode", { exact: true }),
  ).toHaveCount(0);
  expect(fixture.writes.map((w) => w.path)).toEqual(["send"]);
});

for (const width of [390, 600])
  test(`Freigabemail enthält einen klaren sicheren Einstieg bei ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    const email = ownerApprovalEmail({
      spotId,
      spotName: "Beispielbetrieb",
      claimantName: "Beispiel Person",
    });
    await page.setContent(email.html);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCSS(
      "color", "rgb(246, 240, 232)",
    );
    await expect(
      page.getByRole("link", { name: "Deinen Spot öffnen →", exact: true }),
    ).toHaveAttribute("href", `https://www.backyrd.ch/owner/spots/${spotId}`);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath(`owner-email-${width}.png`),
      fullPage: true,
    });
  });

test("Ungespeicherte Spotangaben bleiben beim abgebrochenen Seitenwechsel erhalten", async ({
  page,
}) => {
  const fixture = await ownerFixture(page);
  fixture.state.verified = true;
  await page.route("**/rest/v1/rpc/world_product_authoring_detail_v1", (r) =>
    r.fulfill({
      json: {
        contractVersion: "backyrd.world-knowledge.product-authoring-detail@1.0",
        spotId,
        name: "Beispielbetrieb",
        status: "approved",
        actor: {
          role: "VERIFIED_OWNER",
          entitlement: "OWNER_BASIC",
          allowedAttributeKeys: [
            "identity.name",
            "classification.primary_category",
            "classification.place_types",
          ],
        },
        answers: {
          "identity.name": {
            claimId: "name",
            knowledgeState: "KNOWN_VALUE",
            value: "Beispielbetrieb",
          },
          "classification.primary_category": {
            claimId: "category",
            knowledgeState: "KNOWN_VALUE",
            value: "EAT",
          },
        },
        manifest: null,
        openConflicts: [],
      },
    }),
  );
  await page.goto(`/owner/spots/${spotId}`);
  await page
    .locator('[id="wk-editor-identity.name"]')
    .getByRole("textbox")
    .fill("Noch nicht gespeicherter Name");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "← Meine Spots", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/owner/spots/${spotId}$`));
  await expect(
    page.locator('[id="wk-editor-identity.name"]').getByRole("textbox"),
  ).toHaveValue("Noch nicht gespeicherter Name");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("link", { name: "← Meine Spots", exact: true }).click();
  await expect(page).toHaveURL(/\/owner\/spots$/);
  expect(fixture.writes).toEqual([]);
});

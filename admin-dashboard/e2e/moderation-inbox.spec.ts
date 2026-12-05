import { test, expect, type Page } from "@playwright/test";
const id = "d6080000-0000-4000-8000-000000000020",
  aid = "d6080000-0000-4000-8000-000000000030",
  uid = "d6080000-0000-4000-8000-000000000001";
async function setup(page: Page) {
  const user = {
    id: uid,
    aud: "authenticated",
    role: "authenticated",
    email: "admin@example.invalid",
    app_metadata: {},
    user_metadata: {},
  };
  const enc = (v: unknown) =>
      Buffer.from(JSON.stringify(v)).toString("base64url"),
    exp = Math.floor(Date.now() / 1000) + 3600;
  await page.addInitScript(
    (s) => {
      localStorage.setItem("sb-example-auth-token", JSON.stringify(s));
    },
    {
      access_token: `${enc({ alg: "HS256", typ: "JWT" })}.${enc({ sub: uid, role: "authenticated", exp })}.fixture`,
      refresh_token: "fixture",
      expires_at: exp,
      expires_in: 3600,
      token_type: "bearer",
      user,
    },
  );
  let appealed = true,
    decided = false,
    unconfirmed = false,
    offline = false;
  const writes: Record<string, unknown>[] = [];
  const counts = () => ({
    open: decided ? 0 : 1,
    appeal: decided ? 0 : 1,
    content: 0,
    integrity: 0,
    report: 0,
    technical: 7,
    history: decided ? 1 : 0,
  });
  await page.route("**/auth/v1/user", (r) => r.fulfill({ json: user }));
  await page.route("**/rest/v1/rpc/admin_is_admin_v1", (r) =>
    r.fulfill({ json: true }),
  );
  await page.route("**/rest/v1/rpc/admin_list_product_feedback_v2", (r) =>
    r.fulfill({ json: [] }),
  );
  await page.route("**/rest/v1/rpc/distribution_trust_admin_detail_v1", (r) =>
    r.fulfill({ json: {} }),
  );
  await page.route("**/rest/v1/rpc/safety_admin_task_inbox_v1", (r) => {
    if (offline)
      return r.fulfill({ status: 503, json: { message: "synthetic_offline" } });
    const b = r.request().postDataJSON();
    const history = b.p_view === "history";
    const include =
      (history ? decided : !decided) &&
      (!b.p_search ||
        "Museum".toLowerCase().includes(String(b.p_search).toLowerCase())) &&
      (!b.p_kind || ["all", "appeal"].includes(b.p_kind));
    const row = {
      task_id: aid,
      entry_type: "appeal",
      case_id: id,
      appeal_id: aid,
      report_id: null,
      kind: "appeal",
      bucket: history ? "history" : "open",
      content_type: "review",
      entity_type: "review",
      actor_name: "Philipp",
      spot_name: "Naturhistorisches Museum",
      preview:
        "Bitte den Zusammenhang prüfen. Dies ist eine synthetische Einspruchsbegründung.",
      reason: "context_misunderstood",
      status: history ? "decided" : "submitted",
      action: history ? "overturned" : "remove",
      priority: 100,
      created_at: "2026-12-05T10:00:00Z",
      updated_at: "2026-12-05T11:00:00Z",
    };
    return r.fulfill({
      json: {
        version: 1,
        view: b.p_view ?? "open",
        kind: b.p_kind ?? "all",
        total: include ? 1 : 0,
        offset: b.p_offset ?? 0,
        limit: b.p_limit ?? 0,
        counts: counts(),
        rows: include && b.p_limit !== 0 ? [row] : [],
        observed_at: "2026-12-05T11:00:00Z",
      },
    });
  });
  await page.route("**/rest/v1/rpc/safety_admin_case_detail_v1", (r) =>
    r.fulfill({
      json: {
        case: {
          id,
          priority: 60,
          case_status: appealed ? "appealed" : "decided",
          final_action: decided ? "allow" : "remove",
          final_category: "harassment",
          final_severity: 3,
          final_confidence: 0.9,
          explanation_code: "PRIMARY_HARASSMENT",
        },
        content: {
          id,
          lifecycle_status: decided ? "live" : "removed",
          entity_type: "review",
          entity_id: id,
          text_content: "Synthetischer zu prüfender Reviewtext.",
          content_hash: "frozen-content-hash",
          actor_user_id: uid,
          image_urls: [],
        },
        actor: null,
        signals: [],
        decision_events: [],
        reports: [],
        appeals: [
          {
            id: aid,
            status: appealed ? "submitted" : "decided",
            statement:
              "Bitte den Zusammenhang prüfen. Dies ist eine synthetische Einspruchsbegründung.",
            original_action: "remove",
            outcome: decided ? "overturned" : null,
          },
        ],
        text_jobs: [],
        image_jobs: [],
      },
    }),
  );
  await page.route("**/rest/v1/rpc/safety_admin_decide_appeal_v2", (r) => {
    writes.push(r.request().postDataJSON());
    if (unconfirmed) return r.fulfill({ json: { ok: false } });
    appealed = false;
    decided = true;
    return r.fulfill({ json: { ok: true, appeal_id: aid } });
  });
  return {
    writes,
    setUnconfirmed: (v: boolean) => {
      unconfirmed = v;
    },
    setOffline: () => {
      offline = true;
    },
  };
}
for (const width of [320, 390, 1280])
  test(`Arbeitsliste und Einspruch sind klar und bedienbar bei ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 844 });
    const f = await setup(page);
    await page.goto("/safety-integrity");
    const cards = page.getByRole("article");
    await expect(cards).toHaveCount(1);
    await expect(
      cards.getByRole("heading", {
        name: "Einspruch gegen eine Entscheidung prüfen",
      }),
    ).toBeVisible();
    await expect(
      page.getByText("Automatische Prüfprobleme (7)", { exact: true }),
    ).toBeVisible();
    const bell = page
      .getByRole("button", { name: "1 offene Moderationsaufgaben" })
      .filter({ visible: true });
    await bell.click();
    const dialog = page.getByRole("dialog", {
      name: "Offene Moderationsaufgaben",
    });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByText("1 Aufgabe wartet auf eine menschliche Entscheidung."),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await page.screenshot({
      path: info.outputPath(`inbox-${width}.png`),
      fullPage: true,
    });
    const boxes = await Promise.all(
      [
        cards.getByRole("heading"),
        cards.locator("blockquote"),
        cards.getByRole("link"),
      ].map((x) => x.boundingBox()),
    );
    expect(boxes.every(Boolean)).toBe(true);
    expect(boxes[0]!.y + boxes[0]!.height).toBeLessThanOrEqual(boxes[1]!.y);
    if (width < 760)
      expect(boxes[1]!.y + boxes[1]!.height).toBeLessThanOrEqual(boxes[2]!.y);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await cards
      .getByRole("link", { name: "Einspruch prüfen →", exact: true })
      .click();
    const panel = page.getByRole("region", { name: "Einspruch bearbeiten" });
    await expect(panel).toBeVisible();
    expect(
      await panel
        .locator("blockquote")
        .first()
        .evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
    ).toBe(true);
    await expect(
      page.getByRole("button", { name: "Entscheidung speichern", exact: true }),
    ).toHaveCount(0);
    const save = panel.getByRole("button", {
      name: "Einspruch entscheiden",
      exact: true,
    });
    await expect(save).toBeDisabled();
    await panel
      .getByRole("radio", { name: "Einspruch annehmen", exact: false })
      .check();
    await panel
      .getByLabel("Begründung für den Nutzer")
      .fill("Der Zusammenhang wurde erneut unabhängig geprüft.");
    await save.click();
    await expect(
      page.getByRole("heading", { name: "Entscheidung ansehen", exact: true }),
    ).toBeVisible();
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0].p_expected_content_hash).toBe("frozen-content-hash");
    expect(f.writes[0].p_outcome).toBe("overturned");
    await page.goto("/safety-integrity");
    await expect(page.getByRole("article")).toHaveCount(0);
    await page.getByRole("link", { name: "Erledigt", exact: false }).click();
    await expect(
      page
        .getByRole("article")
        .getByText("Einspruch angenommen", { exact: true }),
    ).toBeVisible();
  });
test("Unbestätigter Einspruch bleibt sichtbar und verhindert einen blinden zweiten Schreibversuch", async ({
  page,
}) => {
  const f = await setup(page);
  f.setUnconfirmed(true);
  await page.goto(`/safety-integrity/${id}`);
  const panel = page.getByRole("region", { name: "Einspruch bearbeiten" });
  await panel
    .getByRole("radio", { name: "Entscheidung bestätigen", exact: false })
    .check();
  const note = panel.getByLabel("Begründung für den Nutzer");
  await note.fill(
    "Die persönliche Beschimpfung bleibt auch im Kontext unzulässig.",
  );
  await panel
    .getByRole("button", { name: "Einspruch entscheiden", exact: true })
    .click();
  await expect(panel.getByRole("alert")).toContainText("nicht bestätigt");
  await expect(note).toHaveValue(
    "Die persönliche Beschimpfung bleibt auch im Kontext unzulässig.",
  );
  await expect(
    panel.getByRole("button", { name: "Aktuellen Stand laden" }),
  ).toBeVisible();
  expect(f.writes).toHaveLength(1);
});
test("Fehlgeschlagene Arbeitsliste wird nicht als leere Aufgabenliste ausgegeben", async ({
  page,
}) => {
  const f = await setup(page);
  f.setOffline();
  await page.goto("/safety-integrity");
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Die Arbeitsliste konnte nicht geladen werden." }),
  ).toContainText("Ein fehlgeschlagener Abruf bedeutet nicht");
  await expect(
    page.getByRole("heading", { name: "Hier ist nichts offen" }),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole("button", { name: "Moderationsaufgaben: Stand nicht aktuell" })
      .filter({ visible: true }),
  ).toBeVisible();
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
const source = await readFile(
  new URL(
    "../../supabase/functions/send-spot-claim-approved-email/email.ts",
    import.meta.url,
  ),
  "utf8",
);
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const { ownerApprovalEmail } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`
);
const spotId = "41000000-0000-4000-8000-000000000001";
test("approved access email lands on the exact canonical Owner spot, retaining a usable plain-text path", () => {
  const email = ownerApprovalEmail({
    spotId,
    spotName: "Beispielbetrieb",
    claimantName: "Person",
  });
  const url = `https://www.backyrd.ch/owner/spots/${spotId}`;
  assert.ok(email.html.includes(`href="${url}"`));
  assert.ok(email.text.includes(url));
  assert.ok(email.text.includes("Backyrd-Konto"));
  assert.equal(email.html.includes("Keywords"), false);
  assert.equal(email.html.includes("Dein Spot wurde verifiziert"), false);
  assert.match(email.subject, /Zugang/);
});
test("requester and Spot names cannot add HTML, links, or subject header lines", () => {
  const email = ownerApprovalEmail({
    spotId,
    spotName: '<a href="https://attacker.invalid">Spot</a>\r\nBcc: fake',
    claimantName: "<img src=x onerror=alert(1)>",
  });
  assert.ok(email.html.includes("&lt;img"));
  assert.ok(email.html.includes("&lt;a href=&quot;https://attacker.invalid"));
  assert.ok(!email.html.includes("<img"));
  assert.ok(!/[\r\n]/.test(email.subject));
  assert.throws(
    () =>
      ownerApprovalEmail({
        spotId: "../../login?redirect=evil",
        spotName: "Unsafe",
      }),
    /invalid_spot_id/,
  );
});

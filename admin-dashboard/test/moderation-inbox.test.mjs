import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const code = ts.transpileModule(
  readFileSync(new URL("../lib/moderationInbox.ts", import.meta.url), "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
const { parseInbox, taskNextStep } = await import(
  "data:text/javascript;base64," + Buffer.from(code).toString("base64")
);
const row = {
  task_id: "d6080000-0000-4000-8000-000000000030",
  entry_type: "appeal",
  case_id: "d6080000-0000-4000-8000-000000000020",
  appeal_id: "d6080000-0000-4000-8000-000000000030",
  report_id: null,
  kind: "appeal",
  bucket: "open",
  content_type: "review",
  entity_type: "review",
  actor_name: "Synthetic",
  spot_name: null,
  preview: "Synthetic author statement",
  reason: "context_misunderstood",
  status: "submitted",
  action: "remove",
  priority: 100,
  created_at: "2026-12-05T10:00:00Z",
  updated_at: "2026-12-05T10:00:00Z",
};
const fixture = () => ({
  version: 1,
  view: "open",
  kind: "all",
  total: 1,
  offset: 0,
  limit: 25,
  counts: {
    open: 1,
    history: 0,
    appeal: 1,
    content: 0,
    report: 0,
    integrity: 0,
    technical: 7,
  },
  rows: [structuredClone(row)],
  observed_at: "2026-12-05T11:00:00Z",
});
test("unknown or malformed inbox responses cannot become zero tasks or actionable links", () => {
  for (const change of [
    (x) => (x.version = 2),
    (x) => (x.counts.open = -1),
    (x) => (x.counts.appeal = "1"),
    (x) => delete x.counts.history,
    (x) => (x.rows[0].case_id = "javascript:alert(1)"),
    (x) => (x.rows[0].appeal_id = "bad"),
    (x) => (x.rows[0].kind = "unknown"),
    (x) => (x.rows[0].created_at = "yesterday"),
    (x) => (x.limit = 0),
    (x) => (x.total = 0),
    (x) => (x.limit = 100000),
  ]) {
    const x = fixture();
    change(x);
    assert.throws(() => parseInbox(x));
  }
  assert.throws(() => parseInbox(null));
  assert.throws(() => parseInbox([]));
});
test("count-only snapshots retain exact totals and do not need content previews", () => {
  const f = fixture();
  f.limit = 0;
  f.rows = [];
  const inbox = parseInbox(f);
  assert.equal(inbox.counts.open, 1);
  assert.equal(inbox.counts.technical, 7);
  assert.deepEqual(inbox.rows, []);
  assert.match(taskNextStep(row), /Begründung lesen/);
  assert.match(
    taskNextStep({ ...row, kind: "integrity" }),
    /beweist keine Manipulation/,
  );
  assert.match(
    taskNextStep({ ...row, kind: "technical" }),
    /kein belegter Regelverstoß/,
  );
});

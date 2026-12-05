export const taskKinds = [
  "appeal",
  "content",
  "integrity",
  "report",
  "technical",
] as const;
export type TaskKind = (typeof taskKinds)[number];
export type InboxView = "open" | "history";
export type Task = {
  task_id: string;
  entry_type: "case" | "appeal" | "report";
  case_id: string | null;
  appeal_id: string | null;
  report_id: string | null;
  kind: TaskKind;
  bucket: InboxView;
  content_type: string;
  entity_type: string;
  actor_name: string;
  spot_name: string | null;
  preview: string;
  reason: string | null;
  status: string;
  action: string | null;
  priority: number;
  created_at: string;
  updated_at: string;
};
export type Counts = Record<TaskKind | "open" | "history", number>;
export type Inbox = {
  version: 1;
  view: InboxView;
  kind: string;
  total: number;
  offset: number;
  limit: number;
  counts: Counts;
  rows: Task[];
  observed_at: string;
};
export const taskLabels: Record<TaskKind, string> = {
  appeal: "Einsprüche",
  content: "Inhalte prüfen",
  integrity: "Bewertungsaktivität",
  report: "Nutzermeldungen",
  technical: "Prüfprobleme",
};
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const record = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw Error("invalid_inbox");
  return v as Record<string, unknown>;
};
const number = (v: unknown) => {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0)
    throw Error("invalid_inbox_count");
  return v;
};
const text = (v: unknown) => {
  if (typeof v !== "string") throw Error("invalid_inbox_text");
  return v;
};
const nullable = (v: unknown) => (v === null ? null : text(v));
const identity = (v: unknown) => {
  if (v === null) return null;
  const id = text(v);
  if (!uuid.test(id)) throw Error("invalid_task_identity");
  return id;
};
const timestamp = (v: unknown) => {
  const s = text(v);
  if (!Number.isFinite(Date.parse(s))) throw Error("invalid_inbox_timestamp");
  return s;
};
export function parseInbox(value: unknown): Inbox {
  const d = record(value),
    c = record(d.counts);
  if (
    d.version !== 1 ||
    !["open", "history"].includes(String(d.view)) ||
    !["all", ...taskKinds].includes(String(d.kind)) ||
    !Array.isArray(d.rows)
  )
    throw Error("invalid_inbox_contract");
  const counts = Object.fromEntries(
    ["open", "history", ...taskKinds].map((k) => [k, number(c[k])]),
  ) as Counts;
  const rows = d.rows.map((value) => {
    const r = record(value);
    if (
      !taskKinds.includes(r.kind as TaskKind) ||
      !["case", "appeal", "report"].includes(String(r.entry_type)) ||
      !["open", "history"].includes(String(r.bucket)) ||
      !uuid.test(String(r.task_id)) ||
      (r.case_id !== null && !uuid.test(String(r.case_id)))
    )
      throw Error("invalid_task_identity");
    return {
      task_id: text(r.task_id),
      entry_type: r.entry_type as Task["entry_type"],
      case_id: identity(r.case_id),
      appeal_id: identity(r.appeal_id),
      report_id: identity(r.report_id),
      kind: r.kind as TaskKind,
      bucket: r.bucket as InboxView,
      content_type: text(r.content_type),
      entity_type: text(r.entity_type),
      actor_name: text(r.actor_name),
      spot_name: nullable(r.spot_name),
      preview: text(r.preview),
      reason: nullable(r.reason),
      status: text(r.status),
      action: nullable(r.action),
      priority: number(r.priority),
      created_at: timestamp(r.created_at),
      updated_at: timestamp(r.updated_at),
    };
  });
  const total = number(d.total),
    offset = number(d.offset),
    limit = number(d.limit);
  if (
    limit > 100 ||
    offset > 100000 ||
    rows.length > limit ||
    rows.length > total
  )
    throw Error("invalid_inbox_page");
  return {
    version: 1,
    view: d.view as InboxView,
    kind: text(d.kind),
    total,
    offset,
    limit,
    counts,
    rows,
    observed_at: timestamp(d.observed_at),
  };
}
export function taskTitle(t: Task): string {
  if (t.kind === "appeal") return "Einspruch gegen eine Entscheidung prüfen";
  if (t.kind === "integrity") return "Auffällige Bewertungsaktivität prüfen";
  if (t.kind === "report") return "Gemeldeten Inhalt prüfen";
  if (t.kind === "technical") return "Unvollständige Vorprüfung klären";
  if (t.content_type === "review") return "Review prüfen";
  if (t.content_type === "profile") return "Profil oder Profilbild prüfen";
  if (t.content_type === "moment") return "Moment prüfen";
  if (t.content_type === "comment") return "Kommentar prüfen";
  return "Inhalt prüfen";
}
export function taskNextStep(t: Task): string {
  if (t.bucket === "history") return "Entscheidung und Begründung nachlesen";
  if (t.kind === "appeal")
    return "Begründung lesen und die bisherige Entscheidung erneut beurteilen.";
  if (t.kind === "integrity")
    return "Bewertung und Verhaltenshinweise im Zusammenhang prüfen. Ein Signal allein beweist keine Manipulation.";
  if (t.reason === "REPORT_CASE_LINK_INCOMPLETE")
    return "Bei dieser Meldung muss die Fallzuordnung oder ihr Abschluss geklärt werden. Eine abgeschlossene Entscheidung wird hier nicht erneut überschrieben.";
  if (t.kind === "technical")
    return "Die automatische Prüfung ist unvollständig oder widersprüchlich. Das ist kein belegter Regelverstoß.";
  if (t.reason === "DIRECT_PERSONAL_ABUSE_PREPUBLICATION")
    return "Vorläufig nicht öffentlich. Inhalt prüfen und freigeben oder begründet entfernen.";
  return "Inhalt und Belege ansehen, danach begründet entscheiden.";
}

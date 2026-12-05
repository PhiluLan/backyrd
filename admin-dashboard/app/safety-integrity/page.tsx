"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

type ConsoleView = "cases" | "reports" | "appeals";
type QueueStatus =
  | "needs_review"
  | "queued"
  | "evaluating"
  | "decided"
  | "failed"
  | "all";

type ModerationAction =
  | "allow"
  | "limit"
  | "temporary_hide"
  | "remove";

type SafetyRow = {
  case_id: string;
  content_item_id: string;
  content_type: string;
  entity_type: string;
  entity_id: string | null;
  spot_id: string | null;
  actor_user_id: string | null;
  actor_name: string | null;
  case_status: string;
  priority: number;
  final_action: string | null;
  final_category: string | null;
  final_severity: number | null;
  final_confidence: number | string | null;
  decision_source: string | null;
  explanation_code: string | null;
  explanation_public: string | null;
  explanation_internal: string | null;
  text_content: string | null;
  image_urls: string[];
  locale: string | null;
  context: Record<string, unknown>;
  lifecycle_status: string;
  latest_reason_codes: string[];
  latest_metadata: Record<string, unknown>;
  created_at: string;
  has_integrity_signal: boolean;
  integrity_signal_count: number;
  integrity_signal_types: string[];
  integrity_risk_level: string | null;
  integrity_score: number | string | null;
};

type ReportRow = {
  report_id: string;
  case_id: string | null;
  content_item_id: string;
  report_status: string;
  report_reason: string;
  report_details: string | null;
  reporter_user_id: string;
  reporter_name: string | null;
  source_surface: string | null;
  content_type: string;
  entity_type: string;
  entity_id: string | null;
  spot_id: string | null;
  text_content: string | null;
  lifecycle_status: string;
  case_status: string | null;
  final_action: string | null;
  final_category: string | null;
  final_severity: number | null;
  report_count: number | string;
  created_at: string;
};

type AppealRow = {
  appeal_id: string;
  case_id: string;
  appeal_status: string;
  appeal_outcome: string | null;
  appeal_reason: string;
  statement: string;
  appellant_user_id: string;
  appellant_name: string | null;
  original_action: string | null;
  original_category: string | null;
  original_severity: number | null;
  original_policy_version: string | null;
  replacement_action: string | null;
  content_type: string;
  spot_id: string | null;
  text_content: string | null;
  submitted_at: string;
  reviewed_at: string | null;
};

type CaseTiming = {
  case_id: string;
  created_at: string;
  updated_at: string;
  decided_at: string | null;
  case_status: string;
  priority: number;
  final_action: string | null;
  final_category: string | null;
  final_severity: number | null;
};

type CaseSort =
  | "decision_newest"
  | "created_newest"
  | "created_oldest"
  | "priority_highest"
  | "severity_highest";

type DecisionDraft = {
  row: SafetyRow;
  action: ModerationAction;
  explanation: string;
} | null;

type AppealDraft = {
  row: AppealRow;
  outcome: "upheld" | "overturned" | "modified";
  replacementAction: ModerationAction | "";
  reviewerNote: string;
  contentHash: string;
  evidenceText: string;
} | null;

const CASE_STATUS_OPTIONS: Array<{
  value: QueueStatus;
  label: string;
}> = [
  { value: "needs_review", label: "Offen" },
  { value: "queued", label: "Wartend" },
  { value: "evaluating", label: "In Analyse" },
  { value: "decided", label: "Entschieden" },
  { value: "failed", label: "Fehlgeschlagen" },
  { value: "all", label: "Alle Fälle" },
];

const REPORT_STATUS_OPTIONS = [
  { value: "all", label: "Alle Meldungen" },
  { value: "attached_to_case", label: "Offen" },
  { value: "under_review", label: "In Prüfung" },
  { value: "resolved_actioned", label: "Maßnahme erfolgt" },
  { value: "resolved_no_violation", label: "Kein Verstoß" },
];

const APPEAL_STATUS_OPTIONS = [
  { value: "all", label: "Alle Einsprüche" },
  { value: "submitted", label: "Neu" },
  { value: "in_review", label: "In Prüfung" },
  { value: "decided", label: "Entschieden" },
  { value: "withdrawn", label: "Zurückgezogen" },
];

const actionLabels: Record<string, string> = {
  allow: "Erlaubt",
  allow_log: "Erlaubt und protokolliert",
  limit: "Begrenzt",
  temporary_hide: "Temporär ausgeblendet",
  remove: "Entfernt",
};

const categoryLabels: Record<string, string> = {
  none: "Kein Verstoß",
  hate: "Hass oder Diskriminierung",
  harassment: "Belästigung oder Ausgrenzung",
  violence: "Gewalt",
  sexual: "Sexuelle Inhalte",
  self_harm: "Selbstgefährdung",
  illicit: "Illegale oder gefährliche Inhalte",
  prohibited_symbols:
    "Verbotene oder extremistische Symbole",
};

const reportReasonLabels: Record<string, string> = {
  hate_discrimination: "Hass oder Diskriminierung",
  harassment_bullying: "Belästigung oder Mobbing",
  violence_threat: "Gewalt oder Bedrohung",
  sexual_content: "Sexuelle Inhalte",
  self_harm: "Selbstgefährdung",
  spam_fraud: "Spam oder Betrug",
  false_spot_information: "Falsche Spot-Informationen",
  privacy_personal_data: "Privatsphäre oder persönliche Daten",
  illegal_dangerous_goods: "Illegale oder gefährliche Angebote",
  other: "Anderer Grund",
};

const appealReasonLabels: Record<string, string> = {
  decision_incorrect: "Entscheidung ist falsch",
  context_misunderstood: "Kontext wurde missverstanden",
  content_changed: "Inhalt wurde geändert",
  account_compromised: "Account war kompromittiert",
  policy_exception: "Richtlinien-Ausnahme",
  other: "Anderer Grund",
};

function relativeTime(value: string): string {
  const created = new Date(value).getTime();
  const diffMinutes = Math.max(
    0,
    Math.round((Date.now() - created) / 60000),
  );

  if (diffMinutes < 1) return "gerade eben";
  if (diffMinutes < 60) return `vor ${diffMinutes} Min.`;

  const hours = Math.round(diffMinutes / 60);
  if (hours < 24) return `vor ${hours} Std.`;

  const days = Math.round(hours / 24);
  return `vor ${days} ${days === 1 ? "Tag" : "Tagen"}`;
}

function splitContent(text: string | null) {
  const lines = (text ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  return {
    title: lines[0] ?? "Unbekannter Inhalt",
    body:
      lines.length > 1
        ? lines.slice(1).join("\n")
        : lines[0] ?? "",
  };
}

function contentTypeLabel(contentType: string): string {
  switch (contentType) {
    case "owner_spot_profile":
      return "Spot-Profiländerung";
    case "owner_spot_intelligence":
      return "Spot-Inhalte & Empfehlungen";
    case "review":
      return "Review";
    case "comment":
      return "Kommentar";
    case "profile":
      return "Nutzerprofil";
    default:
      return "Inhaltsänderung";
  }
}

function isReviewIntegrityCase(row: SafetyRow): boolean {
  return (
    row.content_type === "review" && (
      row.has_integrity_signal ||
      row.explanation_code === "REVIEW_INTEGRITY_SIGNAL"
    )
  );
}

function severityLabel(severity: number | null): string {
  const value = severity ?? 0;
  if (value >= 5) return "Kritisch";
  if (value >= 4) return "Hoch";
  if (value >= 3) return "Mittel";
  if (value >= 1) return "Niedrig";
  return "Unauffällig";
}

function severityColor(severity: number | null): string {
  const value = severity ?? 0;
  if (value >= 4) return "#ff6b6b";
  if (value >= 3) return "#ffb454";
  if (value >= 1) return "#ffd166";
  return "#8fa3b8";
}

function StatusPill({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "warning" | "success" | "danger" | "pink";
}) {
  const tones = {
    neutral: {
      color: "#c4cad4",
      background: "rgba(255,255,255,0.04)",
      border: "rgba(255,255,255,0.09)",
    },
    warning: {
      color: "#ffbd63",
      background: "rgba(255,184,84,0.08)",
      border: "rgba(255,184,84,0.20)",
    },
    success: {
      color: "#78dda6",
      background: "rgba(66,201,125,0.08)",
      border: "rgba(66,201,125,0.20)",
    },
    danger: {
      color: "#ff8585",
      background: "rgba(255,85,85,0.08)",
      border: "rgba(255,85,85,0.20)",
    },
    pink: {
      color: "#ff6d9f",
      background: "rgba(255,79,139,0.10)",
      border: "rgba(255,79,139,0.24)",
    },
  }[tone];

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "7px 10px",
        borderRadius: 999,
        border: `1px solid ${tones.border}`,
        background: tones.background,
        color: tones.color,
        fontSize: 12,
        fontWeight: 800,
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </span>
  );
}

export default function SafetyIntegrityPage() {
  const [view, setView] = useState<ConsoleView>("cases");
  const [caseStatus, setCaseStatus] =
    useState<QueueStatus>("needs_review");
  const [reportStatus, setReportStatus] = useState("all");
  const [appealStatus, setAppealStatus] = useState("submitted");

  const [cases, setCases] = useState<SafetyRow[]>([]);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [appeals, setAppeals] = useState<AppealRow[]>([]);
  const [caseTimings, setCaseTimings] =
    useState<Record<string, CaseTiming>>({});
  const [searchTerm, setSearchTerm] = useState("");
  const [caseSort, setCaseSort] =
    useState<CaseSort>("decision_newest");
  const [categoryFilter, setCategoryFilter] =
    useState("all");
  const [severityFilter, setSeverityFilter] =
    useState("all");

  const [error, setError] = useState("");
  const [decisionErrorText, setDecisionErrorText] = useState("");
  const [loading, setLoading] = useState(true);
  const [workingId, setWorkingId] = useState<string | null>(null);

  const [decisionDraft, setDecisionDraft] =
    useState<DecisionDraft>(null);
  const [appealDraft, setAppealDraft] =
    useState<AppealDraft>(null);

  async function loadCases() {
    const { data, error: loadError } = await supabase.rpc(
      "safety_admin_queue_v3",
      {
        p_status: caseStatus === "all" ? null : caseStatus,
        p_limit: 250,
      },
    );

    if (loadError) throw loadError;

    const loadedCases = (data ?? []) as SafetyRow[];
    setCases(loadedCases);

    const { data: timingData, error: timingError } =
      await supabase.rpc(
        "safety_admin_case_timings_v1",
        { p_limit: 5000 },
      );

    if (timingError) throw timingError;

    const timingMap: Record<string, CaseTiming> = {};
    for (const timing of (timingData ?? []) as CaseTiming[]) {
      timingMap[timing.case_id] = timing;
    }
    setCaseTimings(timingMap);
  }

  async function loadReports() {
    const { data, error: loadError } = await supabase.rpc(
      "safety_admin_reports_queue_v1",
      {
        p_status: reportStatus === "all" ? null : reportStatus,
        p_limit: 250,
      },
    );

    if (loadError) throw loadError;
    setReports((data ?? []) as ReportRow[]);
  }

  async function loadAppeals() {
    const { data, error: loadError } = await supabase.rpc(
      "safety_admin_appeals_queue_v1",
      {
        p_status: appealStatus === "all" ? null : appealStatus,
        p_limit: 250,
      },
    );

    if (loadError) throw loadError;
    setAppeals((data ?? []) as AppealRow[]);
  }

  async function load() {
    setLoading(true);
    setError("");

    try {
      if (view === "cases") await loadCases();
      if (view === "reports") await loadReports();
      if (view === "appeals") await loadAppeals();
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Daten konnten nicht geladen werden.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [view, caseStatus, reportStatus, appealStatus]);

  useEffect(() => {
    setSearchTerm("");

    if (view === "cases") {
      setCaseSort(
        caseStatus === "decided"
          ? "decision_newest"
          : "priority_highest",
      );
    }
  }, [view, caseStatus]);

  const filteredCases = useMemo(() => {
    const query =
      searchTerm.trim().toLocaleLowerCase("de-CH");

    const rows = cases.filter((row) => {
      const timing = caseTimings[row.case_id];
      const haystack = [
        row.case_id,
        row.text_content,
        row.actor_name,
        row.content_type,
        row.entity_type,
        row.final_category,
        row.final_action,
        row.explanation_code,
        isReviewIntegrityCase(row)
          ? "review integrity manipulation spam brigading"
          : null,
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("de-CH");

      const severity = Number(
        timing?.final_severity ??
          row.final_severity ??
          0,
      );

      return (
        (!query || haystack.includes(query)) &&
        (
          categoryFilter === "all" ||
          (
            categoryFilter === "review_integrity" &&
            isReviewIntegrityCase(row)
          ) ||
          row.final_category === categoryFilter
        ) &&
        (
          severityFilter === "all" ||
          (severityFilter === "high" && severity >= 4) ||
          (severityFilter === "medium" && severity === 3) ||
          (severityFilter === "low" && severity <= 2)
        )
      );
    });

    return [...rows].sort((a, b) => {
      const timingA = caseTimings[a.case_id];
      const timingB = caseTimings[b.case_id];

      if (caseSort === "priority_highest") {
        return (
          Number(timingB?.priority ?? b.priority ?? 0) -
          Number(timingA?.priority ?? a.priority ?? 0)
        );
      }

      if (caseSort === "severity_highest") {
        return (
          Number(
            timingB?.final_severity ??
              b.final_severity ??
              0,
          ) -
          Number(
            timingA?.final_severity ??
              a.final_severity ??
              0,
          )
        );
      }

      if (caseSort === "created_oldest") {
        return (
          new Date(
            timingA?.created_at ?? a.created_at,
          ).getTime() -
          new Date(
            timingB?.created_at ?? b.created_at,
          ).getTime()
        );
      }

      if (caseSort === "created_newest") {
        return (
          new Date(
            timingB?.created_at ?? b.created_at,
          ).getTime() -
          new Date(
            timingA?.created_at ?? a.created_at,
          ).getTime()
        );
      }

      return (
        new Date(
          timingB?.decided_at ??
            timingB?.updated_at ??
            b.created_at,
        ).getTime() -
        new Date(
          timingA?.decided_at ??
            timingA?.updated_at ??
            a.created_at,
        ).getTime()
      );
    });
  }, [
    cases,
    caseTimings,
    searchTerm,
    categoryFilter,
    severityFilter,
    caseSort,
  ]);

  const filteredReports = useMemo(() => {
    const query =
      searchTerm.trim().toLocaleLowerCase("de-CH");

    return reports.filter((row) =>
      !query ||
      [
        row.report_id,
        row.report_reason,
        row.report_details,
        row.reporter_name,
        row.text_content,
        row.final_category,
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("de-CH")
        .includes(query),
    );
  }, [reports, searchTerm]);

  const filteredAppeals = useMemo(() => {
    const query =
      searchTerm.trim().toLocaleLowerCase("de-CH");

    return appeals.filter((row) =>
      !query ||
      [
        row.appeal_id,
        row.appeal_reason,
        row.statement,
        row.appellant_name,
        row.text_content,
        row.original_category,
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("de-CH")
        .includes(query),
    );
  }, [appeals, searchTerm]);

  const visibleCount = useMemo(() => {
    if (view === "cases") return filteredCases.length;
    if (view === "reports") return filteredReports.length;
    return filteredAppeals.length;
  }, [
    view,
    filteredCases,
    filteredReports,
    filteredAppeals,
  ]);

  function openDecisionModal(
    row: SafetyRow,
    action: ModerationAction,
  ) {
    const defaults: Record<ModerationAction, string> = {
      allow:
        "Der Inhalt verstößt nicht gegen die Backyrd-Richtlinien.",
      limit:
        "Der Inhalt wurde nach menschlicher Prüfung begrenzt.",
      temporary_hide:
        "Der Inhalt wurde vorübergehend ausgeblendet und wird weiter geprüft.",
      remove:
        "Der Inhalt wurde nach menschlicher Prüfung entfernt.",
    };

    setDecisionErrorText("");
    setDecisionDraft({
      row,
      action,
      explanation: defaults[action],
    });
  }

  async function submitDecision() {
    if (!decisionDraft) return;

    const { row, action, explanation } = decisionDraft;
    setWorkingId(row.case_id);
    setError("");

    const decisionRpc =
      row.entity_type === "spot_owner_change"
        ? "safety_admin_decide_v1"
        : "safety_admin_decide_user_content_v1";

    const { error: decisionError } = await supabase.rpc(
      decisionRpc,
      {
        p_case_id: row.case_id,
        p_action: action,
        p_category: row.final_category,
        p_severity: row.final_severity,
        p_confidence:
          row.final_confidence === null
            ? null
            : Number(row.final_confidence),
        p_public_explanation: explanation.trim() || null,
        p_internal_explanation:
          "Human review via Safety V3 Admin Console.",
        p_reason_codes: [
          "HUMAN_REVIEW",
          `HUMAN_ACTION_${action.toUpperCase()}`,
        ],
      },
    );

    if (decisionError) {
      setDecisionErrorText(decisionError.message);
      setWorkingId(null);
      return;
    }

    setDecisionErrorText("");
    setDecisionDraft(null);
    setWorkingId(null);
    await load();
  }

  async function openAppealModal(
    row: AppealRow,
    outcome: "upheld" | "overturned" | "modified",
  ) {
    setWorkingId(row.appeal_id);
    setError("");
    const { data: detail, error: detailError } = await supabase.rpc("safety_admin_case_detail_v1", { p_case_id: row.case_id });
    setWorkingId(null);
    const content = detail?.content;
    if (detailError || typeof content?.content_hash !== "string" || !content.content_hash) {
      setError("Die aktuellen Belege konnten nicht geladen werden. Bitte öffne den Einspruch erneut.");
      return;
    }
    setAppealDraft({
      row,
      outcome,
      contentHash: content.content_hash,
      evidenceText: typeof content.text_content === "string" ? content.text_content : "Kein Text vorhanden. Öffne die Fallakte für Bildbelege.",
      replacementAction: outcome === "modified" ? "limit" : "",
      reviewerNote:
        outcome === "upheld"
          ? "Die ursprüngliche Entscheidung bleibt bestehen."
          : outcome === "overturned"
            ? "Der Einspruch wurde angenommen und die ursprüngliche Entscheidung aufgehoben."
            : "Die ursprüngliche Maßnahme wurde nach erneuter Prüfung angepasst.",
    });
  }

  async function submitAppealDecision() {
    if (!appealDraft) return;

    const {
      row,
      outcome,
      reviewerNote,
      replacementAction,
    } = appealDraft;

    setWorkingId(row.appeal_id);
    setError("");

    const { data: appealResult, error: appealError } = await supabase.rpc(
      "safety_admin_decide_appeal_v2",
      {
        p_appeal_id: row.appeal_id,
        p_expected_content_hash: appealDraft.contentHash,
        p_outcome: outcome,
        p_reviewer_note: reviewerNote.trim(),
        p_replacement_action:
          outcome === "modified" ? replacementAction : null,
      },
    );

    if (appealError || appealResult?.ok !== true || appealResult?.appeal_id !== row.appeal_id) {
      setError(appealError?.message.includes("content_changed_review_again")
        ? "Der Inhalt wurde inzwischen geändert. Schließe den Dialog und öffne den Einspruch erneut."
        : "Der Einspruch konnte nicht gespeichert werden. Bitte prüfe die Fallakte und versuche es erneut.");
      setWorkingId(null);
      return;
    }

    setAppealDraft(null);
    setWorkingId(null);
    await load();
  }

  const filterOptions =
    view === "cases"
      ? CASE_STATUS_OPTIONS
      : view === "reports"
        ? REPORT_STATUS_OPTIONS
        : APPEAL_STATUS_OPTIONS;

  const activeFilter =
    view === "cases"
      ? caseStatus
      : view === "reports"
        ? reportStatus
        : appealStatus;

  function setActiveFilter(value: string) {
    if (view === "cases") setCaseStatus(value as QueueStatus);
    if (view === "reports") setReportStatus(value);
    if (view === "appeals") setAppealStatus(value);
  }

  return (
    <div
      className="by-page"
      style={{
        padding: "32px 34px 56px",
        maxWidth: 1560,
        margin: "0 auto",
      }}
    >
      <header style={{ marginBottom: 28 }}>
        <div
          style={{
            color: "#ff4f8b",
            fontSize: 13,
            fontWeight: 800,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            marginBottom: 12,
          }}
        >
          Trust & Safety Operations
        </div>

        <h1
          className="by-title"
          style={{
            margin: 0,
            fontSize: "clamp(38px, 4vw, 58px)",
            lineHeight: 1,
            letterSpacing: "-0.045em",
          }}
        >
          Safety & Integrity
        </h1>

        <p
          className="by-subtitle"
          style={{
            maxWidth: 780,
            margin: "16px 0 0",
            fontSize: 17,
            lineHeight: 1.6,
          }}
        >
          Prüfe automatische Treffer, Nutzer-Meldungen und Einsprüche
          in einer gemeinsamen, nachvollziehbaren Moderationskonsole.
        </p>
      </header>

      <nav
        className="by-card"
        style={{
          padding: 8,
          display: "inline-flex",
          gap: 6,
          marginBottom: 18,
          background: "rgba(255,255,255,0.018)",
        }}
      >
        {[
          {
            value: "cases" as ConsoleView,
            label: "Moderationsfälle",
          },
          {
            value: "reports" as ConsoleView,
            label: "Nutzer-Meldungen",
          },
          {
            value: "appeals" as ConsoleView,
            label: "Einsprüche",
          },
        ].map((item) => {
          const selected = view === item.value;

          return (
            <button
              key={item.value}
              type="button"
              onClick={() => setView(item.value)}
              style={{
                border: selected
                  ? "1px solid rgba(255,79,139,0.28)"
                  : "1px solid transparent",
                background: selected
                  ? "rgba(255,79,139,0.10)"
                  : "transparent",
                color: selected ? "#ff6d9f" : "inherit",
                borderRadius: 12,
                padding: "11px 16px",
                font: "inherit",
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              {item.label}
            </button>
          );
        })}

        <a
          href="/safety-integrity/enforcement"
          style={{
            display: "inline-flex",
            alignItems: "center",
            border: "1px solid rgba(255,79,139,0.28)",
            background: "rgba(255,79,139,0.08)",
            color: "#ff78a7",
            borderRadius: 12,
            padding: "11px 16px",
            fontWeight: 800,
            textDecoration: "none",
          }}
        >
          Account Enforcement →
        </a>
      </nav>

      <section
        className="by-card"
        style={{
          padding: 10,
          marginBottom: 22,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 14,
          background: "rgba(255,255,255,0.018)",
        }}
      >
        <div
          style={{
            display: "flex",
            gap: 6,
            flexWrap: "wrap",
          }}
        >
          {filterOptions.map((option) => {
            const selected = activeFilter === option.value;

            return (
              <button
                key={option.value}
                type="button"
                onClick={() => setActiveFilter(option.value)}
                style={{
                  border: selected
                    ? "1px solid rgba(255,255,255,0.12)"
                    : "1px solid transparent",
                  background: selected
                    ? "rgba(255,255,255,0.06)"
                    : "transparent",
                  color: selected ? "#ffffff" : "#aeb4bf",
                  borderRadius: 11,
                  padding: "9px 13px",
                  font: "inherit",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
          }}
        >
          <span className="by-muted by-small">
            {visibleCount} Einträge
          </span>

          <button
            type="button"
            className="by-btn by-btn-soft"
            onClick={() => void load()}
            disabled={loading}
          >
            {loading ? "Aktualisiert…" : "Aktualisieren"}
          </button>
        </div>
      </section>

      <section
        className="by-card"
        style={{
          padding: 14,
          marginBottom: 22,
          display: "grid",
          gridTemplateColumns:
            view === "cases"
              ? "minmax(260px, 1fr) repeat(3, minmax(170px, auto))"
              : "minmax(260px, 1fr)",
          gap: 10,
          background: "rgba(255,255,255,0.018)",
        }}
      >
        <input
          value={searchTerm}
          onChange={(event) =>
            setSearchTerm(event.target.value)
          }
          placeholder={
            view === "cases"
              ? "Inhalt, Nutzer, Kategorie oder Fall-ID suchen …"
              : view === "reports"
                ? "Meldungen durchsuchen …"
                : "Einsprüche durchsuchen …"
          }
          style={{
            width: "100%",
            borderRadius: 12,
            border:
              "1px solid rgba(255,255,255,0.10)",
            background: "rgba(255,255,255,0.035)",
            color: "inherit",
            padding: "11px 13px",
            font: "inherit",
          }}
        />

        {view === "cases" ? (
          <>
            <select
              className="by-select"
              value={caseSort}
              onChange={(event) =>
                setCaseSort(
                  event.target.value as CaseSort,
                )
              }
            >
              <option value="decision_newest">
                Zuletzt entschieden
              </option>
              <option value="priority_highest">
                Höchste Priorität
              </option>
              <option value="severity_highest">
                Höchster Schweregrad
              </option>
              <option value="created_newest">
                Neueste Erstellung
              </option>
              <option value="created_oldest">
                Älteste Erstellung
              </option>
            </select>

            <select
              className="by-select"
              value={categoryFilter}
              onChange={(event) =>
                setCategoryFilter(event.target.value)
              }
            >
              <option value="all">Alle Kategorien</option>
              <option value="review_integrity">
                Review Integrity
              </option>
              <option value="none">Kein Verstoß</option>
              <option value="hate">
                Hass oder Diskriminierung
              </option>
              <option value="harassment">
                Belästigung
              </option>
              <option value="violence">Gewalt</option>
              <option value="sexual">
                Sexuelle Inhalte
              </option>
              <option value="self_harm">
                Selbstgefährdung
              </option>
              <option value="illicit">
                Illegale Inhalte
              </option>
            </select>

            <select
              className="by-select"
              value={severityFilter}
              onChange={(event) =>
                setSeverityFilter(event.target.value)
              }
            >
              <option value="all">
                Alle Schweregrade
              </option>
              <option value="high">
                Hoch und kritisch
              </option>
              <option value="medium">Mittel</option>
              <option value="low">
                Niedrig und unauffällig
              </option>
            </select>
          </>
        ) : null}
      </section>

      <section style={{display:"flex",gap:10,flexWrap:"wrap",marginBottom:18}}>
        <Link href="/safety-integrity/overview" className="by-btn by-btn-soft" style={{textDecoration:"none"}}>Qualität & Monitoring</Link>
        <Link href="/safety-integrity/enforcement" className="by-btn by-btn-soft" style={{textDecoration:"none"}}>Verwarnungen & Kontomaßnahmen</Link>
      </section>

      {error ? (
        <div
          className="by-card"
          style={{
            padding: 18,
            marginBottom: 18,
            color: "#ff7a7a",
          }}
        >
          {error}
        </div>
      ) : null}

      {!loading && visibleCount === 0 ? (
        <div
          className="by-card"
          style={{
            minHeight: 300,
            display: "grid",
            placeItems: "center",
            textAlign: "center",
            padding: 32,
          }}
        >
          <div>
            <div
              style={{
                width: 52,
                height: 52,
                margin: "0 auto 16px",
                borderRadius: 16,
                display: "grid",
                placeItems: "center",
                background: "rgba(255,255,255,0.04)",
                border: "1px solid rgba(255,255,255,0.08)",
              }}
            >
              ✓
            </div>
            <strong style={{ fontSize: 21 }}>
              Keine Einträge in dieser Ansicht
            </strong>
            <div
              className="by-muted"
              style={{ marginTop: 8 }}
            >
              Neue Fälle erscheinen hier automatisch.
            </div>
          </div>
        </div>
      ) : null}

      {view === "cases" ? (
        <div style={{ display: "grid", gap: 18 }}>
          {!loading &&
            filteredCases.map((row) => {
              const content = splitContent(row.text_content);
              const canDecide =
                row.case_status === "needs_review";
              const integrityCase =
                isReviewIntegrityCase(row);

              return (
                <article
                  key={row.case_id}
                  className="by-card"
                  style={{
                    overflow: "hidden",
                    background:
                      "linear-gradient(180deg, rgba(255,255,255,0.025), rgba(255,255,255,0.01))",
                  }}
                >
                  <div
                    style={{
                      padding: "22px 24px",
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 18,
                      borderBottom:
                        "1px solid rgba(255,255,255,0.06)",
                    }}
                  >
                    <div>
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 800,
                          color: "#9da4af",
                          textTransform: "uppercase",
                          letterSpacing: "0.08em",
                          marginBottom: 8,
                        }}
                      >
                        {contentTypeLabel(row.content_type)}
                      </div>

                      {integrityCase ? (
                        <div
                          style={{
                            display: "flex",
                            gap: 8,
                            flexWrap: "wrap",
                            marginBottom: 10,
                          }}
                        >
                          <StatusPill
                            label="Review Integrity"
                            tone="pink"
                          />
                          <StatusPill
                            label={
                              row.integrity_risk_level === "high_risk"
                                ? "Hohes Risiko"
                                : "Auffällig"
                            }
                            tone={
                              row.integrity_risk_level === "high_risk"
                                ? "danger"
                                : "warning"
                            }
                          />
                          {row.integrity_score !== null ? (
                            <StatusPill
                              label={`${Math.round(Number(row.integrity_score) * 100)}% Integrity`}
                            />
                          ) : null}
                        </div>
                      ) : null}

                      <div
                        style={{
                          fontSize: 22,
                          fontWeight: 800,
                          letterSpacing: "-0.02em",
                        }}
                      >
                        {content.title}
                      </div>

                      <div
                        className="by-muted by-small"
                        style={{ marginTop: 7 }}
                      >
                        {integrityCase
                          ? "Bewertung von "
                          : "Geändert von "}
                        {row.actor_name ?? "unbekanntem Nutzer"}
                        {" · "}
                        {relativeTime(row.created_at)}
                      </div>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        gap: 9,
                        alignItems: "center",
                        flexWrap: "wrap",
                        justifyContent: "flex-end",
                      }}
                    >
                      <Link
                        href={`/safety-integrity/${row.case_id}`}
                        className="by-btn by-btn-soft"
                        style={{ textDecoration: "none" }}
                      >
                        Fall öffnen
                      </Link>

                      <StatusPill
                        label={
                          row.case_status === "needs_review"
                            ? "Prüfung erforderlich"
                            : row.case_status === "decided"
                              ? "Entschieden"
                              : row.case_status
                        }
                        tone={
                          row.case_status === "needs_review"
                            ? "warning"
                            : row.case_status === "decided"
                              ? "success"
                              : "neutral"
                        }
                      />
                    </div>
                  </div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "minmax(0, 1.65fr) minmax(320px, 0.85fr)",
                    }}
                  >
                    <div
                      style={{
                        padding: 24,
                        borderRight:
                          "1px solid rgba(255,255,255,0.06)",
                      }}
                    >
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 800,
                          color: "#9da4af",
                          textTransform: "uppercase",
                          letterSpacing: "0.08em",
                          marginBottom: 10,
                        }}
                      >
                        Zu prüfender Inhalt
                      </div>

                      <div
                        style={{
                          padding: 18,
                          borderRadius: 16,
                          background: "rgba(0,0,0,0.22)",
                          border:
                            "1px solid rgba(255,255,255,0.07)",
                          fontSize: 18,
                          lineHeight: 1.55,
                          whiteSpace: "pre-wrap",
                        }}
                      >
                        {content.body ||
                          "Kein zusätzlicher Text vorhanden."}
                      </div>

                      {Array.isArray(row.image_urls) &&
                      row.image_urls.length > 0 ? (
                        <div style={{ marginTop: 20 }}>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 12,
                              marginBottom: 10,
                            }}
                          >
                            <div
                              style={{
                                fontSize: 13,
                                fontWeight: 800,
                                color: "#9da4af",
                                textTransform: "uppercase",
                                letterSpacing: "0.08em",
                              }}
                            >
                              Bildmaterial
                            </div>

                            <div
                              className="by-muted by-small"
                              style={{ whiteSpace: "nowrap" }}
                            >
                              {row.image_urls.length}{" "}
                              {row.image_urls.length === 1
                                ? "Bild"
                                : "Bilder"}
                            </div>
                          </div>

                          <div
                            style={{
                              display: "grid",
                              gridTemplateColumns:
                                "repeat(auto-fit, minmax(260px, 1fr))",
                              gap: 14,
                            }}
                          >
                            {row.image_urls.map(
                              (imageUrl, imageIndex) => (
                                <a
                                  key={`${row.case_id}-${imageIndex}`}
                                  href={imageUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  title="Originalbild öffnen"
                                  style={{
                                    display: "block",
                                    overflow: "hidden",
                                    borderRadius: 18,
                                    background:
                                      "rgba(0,0,0,0.34)",
                                    border:
                                      "1px solid rgba(255,255,255,0.09)",
                                    color: "inherit",
                                    textDecoration: "none",
                                  }}
                                >
                                  <div
                                    style={{
                                      position: "relative",
                                      width: "100%",
                                      minHeight: 320,
                                      maxHeight: 620,
                                      display: "grid",
                                      placeItems: "center",
                                      overflow: "hidden",
                                      background:
                                        "linear-gradient(145deg, rgba(255,255,255,0.035), rgba(0,0,0,0.20))",
                                    }}
                                  >
                                    <img
                                      src={imageUrl}
                                      alt={`Zu prüfendes Bild ${imageIndex + 1}`}
                                      loading="lazy"
                                      style={{
                                        display: "block",
                                        width: "100%",
                                        height: "100%",
                                        minHeight: 320,
                                        maxHeight: 620,
                                        objectFit: "contain",
                                        background: "#070708",
                                      }}
                                    />

                                    <div
                                      style={{
                                        position: "absolute",
                                        left: 12,
                                        right: 12,
                                        bottom: 12,
                                        display: "flex",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        gap: 12,
                                        pointerEvents: "none",
                                      }}
                                    >
                                      <span
                                        style={{
                                          padding: "7px 10px",
                                          borderRadius: 999,
                                          background: "rgba(7,7,8,0.82)",
                                          border:
                                            "1px solid rgba(255,255,255,0.14)",
                                          backdropFilter: "blur(10px)",
                                          color: "#fff",
                                          fontSize: 12,
                                          fontWeight: 800,
                                        }}
                                      >
                                        Bild {imageIndex + 1}
                                      </span>

                                      <span
                                        style={{
                                          padding: "7px 10px",
                                          borderRadius: 999,
                                          background: "rgba(7,7,8,0.82)",
                                          border:
                                            "1px solid rgba(255,255,255,0.14)",
                                          backdropFilter: "blur(10px)",
                                          color: "#fff",
                                          fontSize: 12,
                                          fontWeight: 800,
                                        }}
                                      >
                                        Original öffnen ↗
                                      </span>
                                    </div>
                                  </div>
                                </a>
                              ),
                            )}
                          </div>
                        </div>
                      ) : (
                        <div
                          className="by-muted by-small"
                          style={{
                            marginTop: 16,
                            padding: "13px 15px",
                            borderRadius: 14,
                            background: "rgba(255,255,255,0.025)",
                            border:
                              "1px dashed rgba(255,255,255,0.10)",
                          }}
                        >
                          Für diesen Fall ist kein Bild hinterlegt.
                        </div>
                      )}
                    </div>

                    <aside
                      style={{
                        padding: 24,
                        background: "rgba(255,255,255,0.012)",
                      }}
                    >
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 800,
                          color: "#9da4af",
                          textTransform: "uppercase",
                          letterSpacing: "0.08em",
                          marginBottom: 16,
                        }}
                      >
                        {integrityCase
                          ? "Integrity-Fall"
                          : "Risikobewertung"}
                      </div>

                      <div style={{ display: "grid", gap: 16 }}>
                        {integrityCase ? (
                          <div>
                            <div className="by-muted by-small">
                              Falltyp
                            </div>
                            <strong
                              style={{
                                display: "block",
                                marginTop: 4,
                                color: "#ff6d9f",
                              }}
                            >
                              Review Integrity
                            </strong>
                          </div>
                        ) : null}

                        {integrityCase ? (
                          <div>
                            <div className="by-muted by-small">
                              Automatische Reaktion
                            </div>
                            <strong
                              style={{
                                display: "block",
                                marginTop: 4,
                              }}
                            >
                              Nur menschliche Prüfung
                            </strong>
                          </div>
                        ) : null}
                        <div>
                          <div className="by-muted by-small">
                            Einschätzung
                          </div>
                          <strong
                            style={{
                              display: "block",
                              marginTop: 4,
                              fontSize: 17,
                              color: severityColor(
                                row.final_severity,
                              ),
                            }}
                          >
                            {severityLabel(row.final_severity)}
                          </strong>
                        </div>

                        <div>
                          <div className="by-muted by-small">
                            Kategorie
                          </div>
                          <strong
                            style={{
                              display: "block",
                              marginTop: 4,
                            }}
                          >
                            {categoryLabels[
                              row.final_category ?? "none"
                            ] ??
                              row.final_category ??
                              "—"}
                          </strong>
                        </div>

                        <div>
                          <div className="by-muted by-small">
                            Aktuelle Maßnahme
                          </div>
                          <strong
                            style={{
                              display: "block",
                              marginTop: 4,
                            }}
                          >
                            {actionLabels[
                              row.final_action ?? ""
                            ] ??
                              row.final_action ??
                              "Noch offen"}
                          </strong>
                        </div>
                      </div>
                    </aside>
                  </div>

                  {canDecide ? (
                    <div
                      style={{
                        padding: "16px 24px",
                        borderTop:
                          "1px solid rgba(255,255,255,0.06)",
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 14,
                        alignItems: "center",
                        background: "rgba(0,0,0,0.14)",
                      }}
                    >
                      <div className="by-muted by-small">
                        {integrityCase
                          ? "Prüfe die Integrity-Signale im Falldetail, bevor du entscheidest."
                          : "Wähle eine Maßnahme für diese Änderung."}
                      </div>

                      <div
                        style={{
                          display: "flex",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <Link
                          href={`/safety-integrity/${row.case_id}`}
                          className="by-btn by-btn-soft"
                          style={{ textDecoration: "none" }}
                        >
                          Fall öffnen
                        </Link>
                        <button
                          className="by-btn by-btn-blue"
                          onClick={() =>
                            openDecisionModal(row, "allow")
                          }
                        >
                          Erlauben
                        </button>
                        <button
                          className="by-btn by-btn-soft"
                          onClick={() =>
                            openDecisionModal(row, "limit")
                          }
                        >
                          Begrenzen
                        </button>
                        <button
                          className="by-btn"
                          style={{
                            background: "#7f1d1d",
                            color: "white",
                          }}
                          onClick={() =>
                            openDecisionModal(
                              row,
                              "temporary_hide",
                            )
                          }
                        >
                          Ausblenden
                        </button>
                        <button
                          className="by-btn"
                          style={{
                            background: "#450a0a",
                            color: "white",
                          }}
                          onClick={() =>
                            openDecisionModal(row, "remove")
                          }
                        >
                          Entfernen
                        </button>
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
        </div>
      ) : null}

      {view === "reports" ? (
        <div style={{ display: "grid", gap: 18 }}>
          {!loading &&
            filteredReports.map((row) => {
              const content = splitContent(row.text_content);
              const count = Number(row.report_count ?? 1);

              return (
                <article
                  key={row.report_id}
                  className="by-card"
                  style={{
                    overflow: "hidden",
                    background:
                      "linear-gradient(180deg, rgba(255,255,255,0.025), rgba(255,255,255,0.01))",
                  }}
                >
                  <div
                    style={{
                      padding: "22px 24px",
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 18,
                      borderBottom:
                        "1px solid rgba(255,255,255,0.06)",
                    }}
                  >
                    <div>
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 800,
                          color: "#9da4af",
                          textTransform: "uppercase",
                          letterSpacing: "0.08em",
                          marginBottom: 8,
                        }}
                      >
                        Nutzer-Meldung ·{" "}
                        {contentTypeLabel(row.content_type)}
                      </div>

                      <div
                        style={{
                          fontSize: 22,
                          fontWeight: 800,
                        }}
                      >
                        {content.title}
                      </div>

                      <div
                        className="by-muted by-small"
                        style={{ marginTop: 7 }}
                      >
                        Gemeldet von{" "}
                        {row.reporter_name ?? "unbekanntem Nutzer"}
                        {" · "}
                        {relativeTime(row.created_at)}
                      </div>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        gap: 8,
                        alignItems: "flex-start",
                      }}
                    >
                      {count > 1 ? (
                        <StatusPill
                          label={`${count} Meldungen`}
                          tone="pink"
                        />
                      ) : null}
                      <StatusPill
                        label={
                          row.report_status === "attached_to_case"
                            ? "Offen"
                            : row.report_status === "under_review"
                              ? "In Prüfung"
                              : row.report_status
                        }
                        tone="warning"
                      />
                    </div>
                  </div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "minmax(0, 1.45fr) minmax(320px, 0.9fr)",
                    }}
                  >
                    <div
                      style={{
                        padding: 24,
                        borderRight:
                          "1px solid rgba(255,255,255,0.06)",
                      }}
                    >
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 800,
                          color: "#9da4af",
                          textTransform: "uppercase",
                          letterSpacing: "0.08em",
                          marginBottom: 10,
                        }}
                      >
                        Gemeldeter Inhalt
                      </div>

                      <div
                        style={{
                          padding: 18,
                          borderRadius: 16,
                          background: "rgba(0,0,0,0.22)",
                          border:
                            "1px solid rgba(255,255,255,0.07)",
                          fontSize: 17,
                          lineHeight: 1.55,
                          whiteSpace: "pre-wrap",
                        }}
                      >
                        {content.body || content.title}
                      </div>

                      {row.report_details ? (
                        <div
                          style={{
                            marginTop: 16,
                            padding: 16,
                            borderRadius: 14,
                            background: "rgba(255,255,255,0.025)",
                            border:
                              "1px solid rgba(255,255,255,0.07)",
                          }}
                        >
                          <div
                            className="by-muted by-small"
                            style={{ marginBottom: 6 }}
                          >
                            Kommentar des Meldenden
                          </div>
                          {row.report_details}
                        </div>
                      ) : null}
                    </div>

                    <aside
                      style={{
                        padding: 24,
                        background: "rgba(255,255,255,0.012)",
                      }}
                    >
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 800,
                          color: "#9da4af",
                          textTransform: "uppercase",
                          letterSpacing: "0.08em",
                          marginBottom: 16,
                        }}
                      >
                        Meldungsdetails
                      </div>

                      <div style={{ display: "grid", gap: 16 }}>
                        <div>
                          <div className="by-muted by-small">
                            Grund
                          </div>
                          <strong
                            style={{
                              display: "block",
                              marginTop: 4,
                            }}
                          >
                            {reportReasonLabels[
                              row.report_reason
                            ] ?? row.report_reason}
                          </strong>
                        </div>

                        <div>
                          <div className="by-muted by-small">
                            Zugehöriger Fall
                          </div>
                          <strong
                            style={{
                              display: "block",
                              marginTop: 4,
                            }}
                          >
                            {row.case_status === "needs_review"
                              ? "Prüfung erforderlich"
                              : row.case_status ?? "Nicht vorhanden"}
                          </strong>
                        </div>

                        <div>
                          <div className="by-muted by-small">
                            Aktuelle Maßnahme
                          </div>
                          <strong
                            style={{
                              display: "block",
                              marginTop: 4,
                            }}
                          >
                            {actionLabels[
                              row.final_action ?? ""
                            ] ??
                              row.final_action ??
                              "Noch offen"}
                          </strong>
                        </div>

                        <div>
                          <div className="by-muted by-small">
                            Quelle
                          </div>
                          <strong
                            style={{
                              display: "block",
                              marginTop: 4,
                            }}
                          >
                            {row.source_surface ?? "Backyrd App"}
                          </strong>
                        </div>
                      </div>
                    </aside>
                  </div>
                </article>
              );
            })}
        </div>
      ) : null}

      {view === "appeals" ? (
        <div style={{ display: "grid", gap: 18 }}>
          {!loading &&
            filteredAppeals.map((row) => {
              const content = splitContent(row.text_content);
              const open = ["submitted", "in_review"].includes(
                row.appeal_status,
              );

              return (
                <article
                  key={row.appeal_id}
                  className="by-card"
                  style={{
                    overflow: "hidden",
                    background:
                      "linear-gradient(180deg, rgba(255,255,255,0.025), rgba(255,255,255,0.01))",
                  }}
                >
                  <div
                    style={{
                      padding: "22px 24px",
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 18,
                      borderBottom:
                        "1px solid rgba(255,255,255,0.06)",
                    }}
                  >
                    <div>
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 800,
                          color: "#9da4af",
                          textTransform: "uppercase",
                          letterSpacing: "0.08em",
                          marginBottom: 8,
                        }}
                      >
                        Einspruch ·{" "}
                        {contentTypeLabel(row.content_type)}
                      </div>

                      <div
                        style={{
                          fontSize: 22,
                          fontWeight: 800,
                        }}
                      >
                        {content.title}
                      </div>

                      <div
                        className="by-muted by-small"
                        style={{ marginTop: 7 }}
                      >
                        Eingereicht von{" "}
                        {row.appellant_name ?? "unbekanntem Nutzer"}
                        {" · "}
                        {relativeTime(row.submitted_at)}
                      </div>
                    </div>

                    <StatusPill
                      label={
                        row.appeal_status === "submitted"
                          ? "Neuer Einspruch"
                          : row.appeal_status === "in_review"
                            ? "In Prüfung"
                            : row.appeal_status === "decided"
                              ? "Entschieden"
                              : row.appeal_status
                      }
                      tone={
                        open
                          ? "warning"
                          : row.appeal_outcome === "overturned"
                            ? "success"
                            : "neutral"
                      }
                    />
                  </div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "minmax(0, 1.45fr) minmax(320px, 0.9fr)",
                    }}
                  >
                    <div
                      style={{
                        padding: 24,
                        borderRight:
                          "1px solid rgba(255,255,255,0.06)",
                      }}
                    >
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 800,
                          color: "#9da4af",
                          textTransform: "uppercase",
                          letterSpacing: "0.08em",
                          marginBottom: 10,
                        }}
                      >
                        Stellungnahme
                      </div>

                      <div
                        style={{
                          padding: 18,
                          borderRadius: 16,
                          background: "rgba(0,0,0,0.22)",
                          border:
                            "1px solid rgba(255,255,255,0.07)",
                          fontSize: 17,
                          lineHeight: 1.55,
                          whiteSpace: "pre-wrap",
                        }}
                      >
                        {row.statement}
                      </div>

                      <div
                        style={{
                          marginTop: 16,
                          padding: 16,
                          borderRadius: 14,
                          background: "rgba(255,255,255,0.025)",
                          border:
                            "1px solid rgba(255,255,255,0.07)",
                        }}
                      >
                        <div
                          className="by-muted by-small"
                          style={{ marginBottom: 6 }}
                        >
                          Betroffener Inhalt
                        </div>
                        <div style={{ whiteSpace: "pre-wrap" }}>
                          {content.body || content.title}
                        </div>
                      </div>
                    </div>

                    <aside
                      style={{
                        padding: 24,
                        background: "rgba(255,255,255,0.012)",
                      }}
                    >
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 800,
                          color: "#9da4af",
                          textTransform: "uppercase",
                          letterSpacing: "0.08em",
                          marginBottom: 16,
                        }}
                      >
                        Ursprüngliche Entscheidung
                      </div>

                      <div style={{ display: "grid", gap: 16 }}>
                        <div>
                          <div className="by-muted by-small">
                            Einspruchsgrund
                          </div>
                          <strong
                            style={{
                              display: "block",
                              marginTop: 4,
                            }}
                          >
                            {appealReasonLabels[
                              row.appeal_reason
                            ] ?? row.appeal_reason}
                          </strong>
                        </div>

                        <div>
                          <div className="by-muted by-small">
                            Maßnahme
                          </div>
                          <strong
                            style={{
                              display: "block",
                              marginTop: 4,
                            }}
                          >
                            {actionLabels[
                              row.original_action ?? ""
                            ] ??
                              row.original_action ??
                              "—"}
                          </strong>
                        </div>

                        <div>
                          <div className="by-muted by-small">
                            Kategorie
                          </div>
                          <strong
                            style={{
                              display: "block",
                              marginTop: 4,
                            }}
                          >
                            {categoryLabels[
                              row.original_category ?? "none"
                            ] ??
                              row.original_category ??
                              "—"}
                          </strong>
                        </div>

                        <div>
                          <div className="by-muted by-small">
                            Regelwerk
                          </div>
                          <strong
                            style={{
                              display: "block",
                              marginTop: 4,
                            }}
                          >
                            {row.original_policy_version ?? "—"}
                          </strong>
                        </div>
                      </div>
                    </aside>
                  </div>

                  {open ? (
                    <div
                      style={{
                        padding: "16px 24px",
                        borderTop:
                          "1px solid rgba(255,255,255,0.06)",
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 14,
                        alignItems: "center",
                        background: "rgba(0,0,0,0.14)",
                      }}
                    >
                      <div className="by-muted by-small">
                        Prüfe den Fall unabhängig von der ersten
                        Entscheidung.
                      </div>

                      <div
                        style={{
                          display: "flex",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <button
                          className="by-btn by-btn-soft"
                          onClick={() =>
                            openAppealModal(row, "upheld")
                          }
                        >
                          Entscheidung bestätigen
                        </button>

                        <button
                          className="by-btn"
                          onClick={() =>
                            openAppealModal(row, "modified")
                          }
                        >
                          Maßnahme ändern
                        </button>

                        <button
                          className="by-btn by-btn-blue"
                          onClick={() =>
                            openAppealModal(row, "overturned")
                          }
                        >
                          Einspruch annehmen
                        </button>
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
        </div>
      ) : null}

      {decisionDraft ? (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            display: "grid",
            placeItems: "center",
            padding: 28,
            background: "rgba(0,0,0,0.82)",
            backdropFilter: "blur(18px)",
          }}
        >
          <section
            style={{
              width: "min(680px, 100%)",
              borderRadius: 24,
              border: "1px solid rgba(255,255,255,0.10)",
              background:
                "linear-gradient(180deg, #151519, #0d0d10)",
              boxShadow: "0 36px 120px rgba(0,0,0,0.72)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                padding: "24px 26px 20px",
                display: "flex",
                justifyContent: "space-between",
                gap: 20,
                borderBottom:
                  "1px solid rgba(255,255,255,0.06)",
              }}
            >
              <div>
                <div
                  className="by-muted by-small"
                  style={{
                    textTransform: "uppercase",
                    letterSpacing: "0.1em",
                    fontWeight: 800,
                    marginBottom: 8,
                  }}
                >
                  Entscheidung bestätigen
                </div>
                <h2 style={{ margin: 0 }}>
                  {decisionDraft.action === "allow"
                    ? "Inhalt erlauben"
                    : decisionDraft.action === "limit"
                      ? "Inhalt begrenzen"
                      : decisionDraft.action === "temporary_hide"
                        ? "Inhalt ausblenden"
                        : "Inhalt entfernen"}
                </h2>
              </div>

              <button
                className="by-btn by-btn-soft"
                onClick={() => setDecisionDraft(null)}
                disabled={Boolean(workingId)}
              >
                ×
              </button>
            </div>

            <div style={{ padding: "22px 26px" }}>
              {decisionErrorText ? (
                <div
                  style={{
                    marginBottom: 16,
                    padding: "12px 14px",
                    borderRadius: 12,
                    border: "1px solid rgba(255,90,90,0.22)",
                    background: "rgba(255,70,70,0.08)",
                    color: "#ff8f8f",
                    fontSize: 13,
                    lineHeight: 1.5,
                  }}
                >
                  Entscheidung konnte nicht gespeichert werden:{" "}
                  {decisionErrorText}
                </div>
              ) : null}

              <label
                htmlFor="decision-note"
                style={{ fontWeight: 800 }}
              >
                Begründung
              </label>

              <textarea
                id="decision-note"
                value={decisionDraft.explanation}
                onChange={(event) =>
                  setDecisionDraft((current) =>
                    current
                      ? {
                          ...current,
                          explanation: event.target.value,
                        }
                      : current,
                  )
                }
                rows={5}
                style={{
                  width: "100%",
                  marginTop: 10,
                  minHeight: 132,
                  borderRadius: 16,
                  border:
                    "1px solid rgba(255,255,255,0.10)",
                  background: "rgba(255,255,255,0.035)",
                  color: "inherit",
                  padding: 15,
                  font: "inherit",
                }}
              />
            </div>

            <div
              style={{
                padding: "18px 26px 22px",
                display: "flex",
                justifyContent: "flex-end",
                gap: 10,
                borderTop:
                  "1px solid rgba(255,255,255,0.06)",
              }}
            >
              <button
                className="by-btn by-btn-soft"
                onClick={() => setDecisionDraft(null)}
                disabled={Boolean(workingId)}
              >
                Abbrechen
              </button>
              <button
                className="by-btn by-btn-blue"
                onClick={() => void submitDecision()}
                disabled={
                  Boolean(workingId) ||
                  !decisionDraft.explanation.trim()
                }
              >
                {workingId
                  ? "Wird gespeichert…"
                  : "Entscheidung bestätigen"}
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {appealDraft ? (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            display: "grid",
            placeItems: "center",
            padding: 28,
            background: "rgba(0,0,0,0.82)",
            backdropFilter: "blur(18px)",
          }}
        >
          <section
            style={{
              width: "min(700px, 100%)",
              borderRadius: 24,
              border: "1px solid rgba(255,255,255,0.10)",
              background:
                "linear-gradient(180deg, #151519, #0d0d10)",
              boxShadow: "0 36px 120px rgba(0,0,0,0.72)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                padding: "24px 26px 20px",
                display: "flex",
                justifyContent: "space-between",
                gap: 20,
                borderBottom:
                  "1px solid rgba(255,255,255,0.06)",
              }}
            >
              <div>
                <div
                  className="by-muted by-small"
                  style={{
                    textTransform: "uppercase",
                    letterSpacing: "0.1em",
                    fontWeight: 800,
                    marginBottom: 8,
                  }}
                >
                  Einspruch entscheiden
                </div>

                <h2 style={{ margin: 0 }}>
                  {appealDraft.outcome === "upheld"
                    ? "Entscheidung bestätigen"
                    : appealDraft.outcome === "overturned"
                      ? "Einspruch annehmen"
                      : "Maßnahme ändern"}
                </h2>
              </div>

              <button
                className="by-btn by-btn-soft"
                onClick={() => setAppealDraft(null)}
                disabled={Boolean(workingId)}
              >
                ×
              </button>
            </div>

            <div style={{ padding: "22px 26px 0" }}>
              <div
                className="by-muted by-small"
                style={{ marginBottom: 8 }}
              >
                Stellungnahme
              </div>
              <div
                style={{
                  padding: 16,
                  borderRadius: 16,
                  background: "rgba(0,0,0,0.22)",
                  border:
                    "1px solid rgba(255,255,255,0.07)",
                  lineHeight: 1.5,
                }}
              >
                {appealDraft.row.statement}
                <p style={{ fontWeight: 700, marginTop: 16 }}>Aktueller Inhalt</p>
                <p style={{ whiteSpace: "pre-wrap" }}>{appealDraft.evidenceText}</p>
                <a href={`/safety-integrity/${appealDraft.row.case_id}`}>Fallakte mit allen Belegen öffnen →</a>
              </div>
            </div>

            {appealDraft.outcome === "modified" ? (
              <div style={{ padding: "20px 26px 0" }}>
                <label
                  htmlFor="replacement-action"
                  style={{
                    display: "block",
                    fontWeight: 800,
                    marginBottom: 8,
                  }}
                >
                  Neue Maßnahme
                </label>

                <select
                  id="replacement-action"
                  className="by-select"
                  value={appealDraft.replacementAction}
                  onChange={(event) =>
                    setAppealDraft((current) =>
                      current
                        ? {
                            ...current,
                            replacementAction:
                              event.target
                                .value as ModerationAction,
                          }
                        : current,
                    )
                  }
                  style={{ width: "100%" }}
                >
                  <option value="allow">Erlauben</option>
                  <option value="limit">Begrenzen</option>
                  <option value="temporary_hide">
                    Temporär ausblenden
                  </option>
                  <option value="remove">Entfernen</option>
                </select>
              </div>
            ) : null}

            <div style={{ padding: "20px 26px" }}>
              <label
                htmlFor="appeal-note"
                style={{ fontWeight: 800 }}
              >
                Begründung
              </label>

              <textarea
                id="appeal-note"
                value={appealDraft.reviewerNote}
                onChange={(event) =>
                  setAppealDraft((current) =>
                    current
                      ? {
                          ...current,
                          reviewerNote: event.target.value,
                        }
                      : current,
                  )
                }
                rows={5}
                style={{
                  width: "100%",
                  marginTop: 10,
                  minHeight: 132,
                  borderRadius: 16,
                  border:
                    "1px solid rgba(255,255,255,0.10)",
                  background: "rgba(255,255,255,0.035)",
                  color: "inherit",
                  padding: 15,
                  font: "inherit",
                }}
              />
            </div>

            <div
              style={{
                padding: "18px 26px 22px",
                display: "flex",
                justifyContent: "flex-end",
                gap: 10,
                borderTop:
                  "1px solid rgba(255,255,255,0.06)",
              }}
            >
              <button
                className="by-btn by-btn-soft"
                onClick={() => setAppealDraft(null)}
                disabled={Boolean(workingId)}
              >
                Abbrechen
              </button>

              <button
                className="by-btn by-btn-blue"
                onClick={() => void submitAppealDecision()}
                disabled={
                  Boolean(workingId) ||
                  appealDraft.reviewerNote.trim().length < 10 || appealDraft.reviewerNote.trim().length > 2000 ||
                  (appealDraft.outcome === "modified" &&
                    !appealDraft.replacementAction)
                }
              >
                {workingId
                  ? "Wird gespeichert…"
                  : "Entscheidung bestätigen"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}

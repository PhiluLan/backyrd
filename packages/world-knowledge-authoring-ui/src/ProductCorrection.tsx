"use client";
import { commonFieldSections } from "./common-field-sections";
import { authoringRpcErrorMessage } from "./authoring-rpc-errors";

import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import {
  AUTHORING_FIELDS, AUTHORING_STEPS, getAuthoringFieldsForContext,
  validateAuthoringSubmission, parseDiscoveryProfile, evaluateAuthoringReadiness, type DiscoveryProfile, type AuthoringField,
} from "@backyrd/world-knowledge-core/browser";
import { getSpotCareSteps, commonSpotAuthoringFields, type ExperienceWorkspace } from "./experience-authoring";
import type { RpcResult, WorldAuthoringClient } from "./session";

type Answer = {
  claimId: string;
  knowledgeState: string;
  value: unknown;
  validUntil?: string | null;
  observedAt?: string;
  confirmationDueAt?: string;
  visibility?: string;
};
type Detail = {
  contractVersion: string;
  spotId: string;
  name: string;
  status: string;
  actor: { role: "ADMIN" | "VERIFIED_OWNER"; entitlement?: "ADMIN" | "OWNER_BASIC" | "OWNER_PRO"; allowedAttributeKeys: string[] };
  answers: Record<string, Answer>;
  openConflicts: Array<{ class: string; attributeKey: string | null; reasonCodes: string[] }>;
  manifest: null | { manifestHash: string; worldSnapshot: unknown };
};
/** Explicit Admin review retries the normal writer; it never releases a hold itself. */
export function HeldExperienceReview({answer,role,canWrite,onConfirm}:{answer?:Answer;role?:string;canWrite:boolean;onConfirm:()=>Promise<void>}) {
  const [confirmed,setConfirmed]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState("");
  const inFlight=useRef(false);
  if (role!=="ADMIN" || !canWrite || answer?.visibility!=="SHADOW_HELD" || answer.knowledgeState!=="KNOWN_VALUE") return null;
  const retry=async()=>{
    if (!confirmed || inFlight.current) return;
    inFlight.current=true;setSaving(true);setError("");
    try { await onConfirm(); }
    catch(cause) {setError(cause instanceof Error?cause.message:"Die Bestätigung konnte nicht abgeschlossen werden. Bitte lade den Ort neu.");}
    finally {inFlight.current=false;setSaving(false);}
  };
  return <section className="wk-panel" aria-label="Gehaltenes Angebotsprofil prüfen">
    <h3>Angebotsprofil noch nicht öffentlich</h3>
    <p>Die Angaben sind gespeichert und wurden zur Sicherheitsprüfung zurückgehalten. Nach deiner Prüfung kannst du den unveränderten Stand erneut speichern. Der Sicherheitsfilter bleibt dabei aktiv.</p>
    <label><input type="checkbox" checked={confirmed} disabled={saving} onChange={event=>setConfirmed(event.target.checked)}/> Ich habe das vollständige Profil und seine Belege geprüft und bestätige diese Angaben.</label>
    <button type="button" disabled={!confirmed||saving} onClick={()=>void retry()}>{saving?"Wird erneut geprüft …":"Geprüftes Profil erneut speichern"}</button>
    {error&&<p role="alert">{error}</p>}
  </section>;
}
type SnapshotConflict = { severity?: string; attributeKeys?: string[] };
const snapshotConflicts = (detail: Detail | null): SnapshotConflict[] => {
  const snapshot = detail?.manifest?.worldSnapshot;
  if (!snapshot || typeof snapshot !== "object" || !("conflicts" in snapshot)) return [];
  const conflicts = snapshot.conflicts;
  return Array.isArray(conflicts) ? conflicts.filter((item): item is SnapshotConflict =>
    item !== null && typeof item === "object" && Array.isArray(item.attributeKeys)) : [];
};
function ProfileStatus({detail, onOpen}: {detail: Detail; onOpen(key: string): void}) {
  const category = detail.answers["classification.primary_category"]?.value;
  const guidance = {placeTypes: detail.answers["classification.place_types"]?.value, onsiteOfferings: detail.answers["offering.onsite"]?.value};
  const relevant = AUTHORING_STEPS.flatMap(step => getAuthoringFieldsForContext(step.id, category, guidance))
    .filter(field => detail.actor.allowedAttributeKeys.includes(field.attributeKey) && field.control !== "DISCOVERY_PROFILE");
  const allowed = new Set(relevant.map(field => field.attributeKey));
  const required = evaluateAuthoringReadiness({answers: detail.answers}).blocking.filter(issue => allowed.has(issue.attributeKey));
  const missing = relevant.filter(field => !detail.answers[field.attributeKey] && !required.some(issue => issue.attributeKey === field.attributeKey));
  const unknown = relevant.filter(field => detail.answers[field.attributeKey]?.knowledgeState === "UNKNOWN");
  const conflicts = snapshotConflicts(detail);
  const groups = new Map<string, {attributeKey: string; reason: string; count: number}>();
  for (const note of detail.openConflicts) {
    const reason = note.reasonCodes.includes("CONCURRENT_AUTHORITATIVE_CONFLICT")
      ? "Unterschiedliche bestätigte Fassungen wurden innerhalb von fünf Minuten gespeichert. Dadurch wurde eine Prüfung angelegt; das ist kein Hinweis auf ein leeres Feld."
      : note.class === "CONTENT_SAFETY" ? "Eine gespeicherte Angabe wartet auf eine Inhaltsprüfung."
      : note.class === "CONFIRMATION_DUE" ? "Eine Angabe soll erneut bestätigt werden."
      : "Zu dieser Angabe liegt ein separater Prüfauftrag vor. Die genaue Ursache ist hier nicht verfügbar.";
    const id = JSON.stringify([note.attributeKey, note.class, [...note.reasonCodes].sort()]);
    const group = groups.get(id);
    if (group) group.count += 1;
    else groups.set(id, {attributeKey: note.attributeKey ?? "", reason, count: 1});
  }
  return <section className="wk-profile-status" aria-label="Profilstatus und offene Angaben">
    <h2>Was ist noch offen?</h2>
    <p><strong>{required.length ? `${required.length} ${required.length === 1 ? "Pflichtangabe oder Zuordnung" : "Pflichtangaben oder Zuordnungen"} prüfen` : "Grundlegende Pflichtangaben vorhanden"}</strong></p>
    <p>{detail.manifest ? conflicts.length ? `${conflicts.length} ${conflicts.length === 1 ? "Widerspruch" : "Widersprüche"} in der aktuellen Datenansicht.` : "Die aktuelle Datenansicht enthält keine Widersprüche." : "Die aktuelle Datenansicht wurde noch nicht erstellt."} Das bestätigt keine vollständige inhaltliche Prüfung aller Angebote und Bereiche.</p>
    {required.length > 0 && <ul>{required.map(issue => <li key={issue.id}><strong>{issue.label}</strong>: {issue.explanation} <button type="button" className="wk-secondary" onClick={() => onOpen(issue.attributeKey)}>Angabe prüfen: {issue.label}</button></li>)}</ul>}
    <details><summary>{missing.length} optionale Felder ohne allgemeinen Eintrag · {unknown.length} bewusst unbekannt</summary>
      <p>Optionale Felder sind keine Speicherfehler. Angaben können bereits bei einem Angebot oder Bereich vorhanden sein; du musst sie hier nicht wiederholen. Ergänze nur, was für den gesamten Spot gilt und verlässlich bekannt ist. Preise, Zeiten und Regeln einzelner Angebote prüfst du in deren Bearbeitung.</p>
      <ul>{[...missing, ...unknown].map(field => <li key={field.attributeKey}><span>{field.label} — {detail.answers[field.attributeKey]?.knowledgeState === "UNKNOWN" ? "bewusst unbekannt" : "kein allgemeiner Eintrag"}</span><button type="button" className="wk-secondary" onClick={() => onOpen(field.attributeKey)}>Öffnen: {field.label}</button></li>)}</ul>
    </details>
    {groups.size > 0 && <details className="wk-review-notices" open><summary>{detail.openConflicts.length} {detail.openConflicts.length === 1 ? "separate Prüfnotiz" : "separate Prüfnotizen"} zu {new Set(detail.openConflicts.map(note => note.attributeKey)).size} {new Set(detail.openConflicts.map(note => note.attributeKey)).size === 1 ? "Angabe" : "Angaben"}</summary>
      <p>Prüfnotizen sind keine Liste fehlender Antworten und verhindern das Speichern nicht. Sie bleiben bis zur gesonderten Prüfung offen, auch wenn die aktuelle Datenansicht keinen Widerspruch mehr enthält.</p>
      <ul>{[...groups.entries()].map(([id, group]) => <li key={id}><strong>{fieldLabel(group.attributeKey)}{group.count > 1 ? ` · ${group.count} Prüfnotizen` : ""}</strong><p>{group.reason}</p>{allowed.has(group.attributeKey) ? <button type="button" className="wk-secondary" onClick={() => onOpen(group.attributeKey)}>Angabe prüfen: {fieldLabel(group.attributeKey)}</button> : <span>Diese Angabe ist mit deinem Zugriff nicht bearbeitbar.</span>}</li>)}</ul>
    </details>}
  </section>;
}

export type ProductFieldInputProps = {
  field: AuthoringField;
  answer?: Answer;
  candidate?: { candidateId: string; value: unknown };
  initialDraft?: { key: string; value: unknown };
  onDiscardDraft?(): void;
  onDraftValueChange?(value: unknown, validUntil: string): void;
  applicability?: string;
  referenceValue?: unknown;
  existingAnswers?: Readonly<Record<string,unknown>>;
  onDraftChange?(dirty:boolean):void;
  onContinue?():void;
  experienceWorkspace?:ExperienceWorkspace;
  sharedFacilitiesManaged?:boolean;
  commonContent?:ReactNode|((renderOwnAnswer:(attributeKey:string)=>ReactNode)=>ReactNode);
  ownAnswerEditor?:ReactNode;
  navigationBlocked?:boolean;
  requestedField?:{key:string}|null;
  onPrepareDiscovery?(sourceText:string):Promise<DiscoveryProfile>;
  onSave(state: string, value: unknown, validUntil?: string): Promise<void>;
  onSaveCandidate?(value: readonly string[]): Promise<void>;
  onApplicability?(value: "NOT_APPLICABLE" | "APPLICABLE"): Promise<void>;
  onConfirm?(): Promise<void>;
  onError(error: string | null): void;
  disabled: boolean;
  disabledReason?: string;
};
export type ProductCorrectionProps = {
  client: WorldAuthoringClient;
  prepareDiscovery?(spotId:string,sourceText:string):Promise<DiscoveryProfile>;
  rebuild(spotId: string, idempotencyKey: string): Promise<unknown>;
  search?: (query: string) => Promise<ProductAdminSpotSearch>;
  addressPicker?: ComponentType<{ disabled: boolean; onSelect(value: ProductAddressSelection | null): void }>;
  initialSpotId?: string;
  surface?: "ADMIN" | "OWNER";
};
export type ProductAddressSelection = { addressLine1: string; locality: string; countryCode: string; latitude: number; longitude: number };
export type ProductAdminSpotSearch = {
  contractVersion: "backyrd.world-knowledge.product-admin-spot-search@1.0";
  spots: Array<{ spotId: string; name: string; city: string | null }>;
  hasMore: boolean;
};
type CatalogCoverage = {
  contractVersion: "backyrd.world-knowledge.approved-catalog-coverage@1.0";
  approved: number;
  withClaims: number;
  withSnapshots: number;
  missingCity: number;
  authoringActive: boolean;
};
type CatalogBatch = {
  contractVersion: "backyrd.world-knowledge.approved-catalog-bootstrap@1.0";
  processed: number;
  claimsCreated: number;
  snapshotsRebuilt: number;
  nextCursor: string | null;
  complete: boolean;
};
type SearchState = "LOADING" | "RESULTS" | "EMPTY" | "BACKEND_NOT_PUBLISHED" | "FORBIDDEN" | "UNAVAILABLE";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const errorCode = (error: unknown) => error instanceof Error ? error.message : "";
const messageOf = (error: unknown) => {
  const code = errorCode(error);
  if (code === "WORLD_BACKEND_NOT_PUBLISHED" || /PGRST202|Could not find the function|does not exist/i.test(code)) return "World Knowledge ist hier noch nicht vollständig verfügbar.";
  if (code.includes("world_product_authoring_authority_off") || code.includes("world_product_admin_authoring_off")) return "Die Spot-Pflege ist derzeit ausgeschaltet. Deine Eingaben bleiben erhalten.";
  if (code === "WORLD_ADMIN_FORBIDDEN" || code === "admin_required") return "Du bist für diesen Spot nicht berechtigt.";
  if (code === "WORLD_SERVICE_UNAVAILABLE" || code.startsWith("world_product_reader_")) return "World Knowledge ist derzeit nicht erreichbar. Deine Eingaben bleiben erhalten.";
  return code.startsWith("Bitte ") || code.startsWith("Der ") || code.startsWith("Die ") || code.startsWith("Du ") || code.startsWith("Für ") || code.startsWith("World ")
    ? code : "Die Aktion konnte nicht abgeschlossen werden. Deine Eingaben bleiben erhalten.";
};
const safeRpcMessage = authoringRpcErrorMessage;
const searchFailure = (error: unknown): SearchState => {
  const code = errorCode(error);
  return code === "WORLD_BACKEND_NOT_PUBLISHED" ? "BACKEND_NOT_PUBLISHED"
    : code === "WORLD_ADMIN_FORBIDDEN" || code === "admin_required" ? "FORBIDDEN" : "UNAVAILABLE";
};
const fieldLabel = (key: string) => AUTHORING_FIELDS.find((field) => field.attributeKey === key)?.label ?? "Betroffene Angabe";
/** Product authoring uses the same typed editors as the local Founder workflow,
 * but only server-authorized keys and the Product append-only RPCs. */
export function WorldProductCorrection({ client, prepareDiscovery, search, addressPicker: AddressPicker, initialSpotId, surface = "ADMIN", FieldEditor }: ProductCorrectionProps & {
  FieldEditor: ComponentType<ProductFieldInputProps>;
}) {
  const [spotId, setSpotId] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [step, setStep] = useState(0);
  const [sourceHelpOpen,setSourceHelpOpen]=useState(false);
  const [fieldTarget,setFieldTarget] = useState<{key:string}|null>(null);
  useEffect(() => {
    if (!fieldTarget) return;
    const element = document.getElementById(`wk-editor-${fieldTarget.key}`);
    if (!element) return;
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement) parent.open = true;
    }
    element.focus({preventScroll:true});
    element.scrollIntoView({block:"start"});
  }, [fieldTarget,step]);
  const [fieldDrafts,setFieldDrafts] = useState<Record<string,boolean>>({});
  const scopedDraftDirty = Object.values(fieldDrafts).some(Boolean);
  const markFieldDraft = useCallback((key:string,dirty:boolean)=>{
    setFieldDrafts(current=>current[key]===dirty?current:{...current,[key]:dirty});
  },[]);
  useEffect(() => {
    const guard=(event:BeforeUnloadEvent)=>{if(scopedDraftDirty){event.preventDefault();}};
    const guardLink = (event: MouseEvent) => {
      if (!scopedDraftDirty || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      const destination = new URL(link.href,window.location.href);
      if (!["http:","https:"].includes(destination.protocol) || destination.origin !== window.location.origin || (destination.origin === window.location.origin && destination.pathname === window.location.pathname && destination.search === window.location.search)) return;
      if (!window.confirm("Du hast ungespeicherte Angaben. Möchtest du die Seite verlassen und diese Eingaben verwerfen?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload",guard);
    document.addEventListener("click",guardLink,true);
    return ()=>{window.removeEventListener("beforeunload",guard);document.removeEventListener("click",guardLink,true);};
  }, [scopedDraftDirty]);
  const [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);
  const [saveNotice,setSaveNotice] = useState<{text:string}|null>(null);
  useEffect(()=>{
    if(!saveNotice)return;
    const timer=window.setTimeout(()=>setMessage(current=>current===saveNotice.text?"":current),2000);
    return ()=>window.clearTimeout(timer);
  },[saveNotice]);
  const showSaveSuccess = (text: string) => {
    setMessage(text);setMessageIsError(false);setSaveNotice({text});
  };
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<ProductAdminSpotSearch["spots"]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [searchState, setSearchState] = useState<SearchState>("LOADING");
  const [coverage, setCoverage] = useState<CatalogCoverage | null>(null);
  const [catalogBusy, setCatalogBusy] = useState(false);
  const [catalogProgress, setCatalogProgress] = useState(0);
  const [catalogError, setCatalogError] = useState("");
  const [addressSelection, setAddressSelection] = useState<ProductAddressSelection | null>(null);
  const [spotPickerOpen, setSpotPickerOpen] = useState(true);
  const searchSequence = useRef(0);
  const loadSequence = useRef(0);
  const initialSpotLoaded = useRef(false);

  const findSpots = useCallback(async (term: string) => {
    if (!search) return;
    const sequence = ++searchSequence.current;
    setSearchState("LOADING");
    try {
      const result = await search(term);
      if (sequence !== searchSequence.current) return;
      if (result.contractVersion !== "backyrd.world-knowledge.product-admin-spot-search@1.0"
        || !Array.isArray(result.spots) || typeof result.hasMore !== "boolean") throw new Error("WORLD_SEARCH_RESPONSE_INVALID");
      setMatches(result.spots);
      setHasMore(result.hasMore);
      setSearchState(result.spots.length ? "RESULTS" : "EMPTY");
    } catch (error) {
      if (sequence !== searchSequence.current) return;
      setMatches([]);
      setHasMore(false);
      setSearchState(searchFailure(error));
    }
  }, [search]);
  useEffect(() => {
    if (!search || initialSpotId) return;
    const timer = window.setTimeout(() => { void findSpots(query.trim()); }, query.trim() ? 300 : 0);
    return () => { window.clearTimeout(timer); searchSequence.current += 1; };
  }, [findSpots, query, search, initialSpotId]);

  const refreshCoverage = useCallback(async () => {
    if (!search || initialSpotId || surface === "OWNER") return;
    const { data, error } = await client.rpc<CatalogCoverage>("world_product_admin_catalog_coverage_v1");
    if (error || !data || data.contractVersion !== "backyrd.world-knowledge.approved-catalog-coverage@1.0") {
      setCatalogError(error ? safeRpcMessage(error) : "Der Bestandsstatus konnte nicht geprüft werden.");
      return;
    }
    setCoverage(data);
    setCatalogError("");
  }, [client, search, surface, initialSpotId]);
  useEffect(() => { void refreshCoverage(); }, [refreshCoverage]);
  const bootstrapCatalog = async () => {
    if (!coverage?.authoringActive || catalogBusy) return;
    setCatalogBusy(true);
    setCatalogError("");
    setCatalogProgress(0);
    let cursor: string | null = null;
    try {
      // Every batch commits independently. Restarting after an interruption is
      // safe: the backend skips existing claims and current snapshots.
      for (let batchNumber = 0; batchNumber < 1000; batchNumber += 1) {
        const response: RpcResult<CatalogBatch> = await client.rpc<CatalogBatch>("world_product_admin_bootstrap_catalog_v1", {
          p_cursor: cursor,
          p_limit: 10,
          p_acknowledgement: "APPROVED_CATALOG_BASELINE_ONLY",
        });
        const { data, error } = response;
        if (error || !data || data.contractVersion !== "backyrd.world-knowledge.approved-catalog-bootstrap@1.0"
          || typeof data.processed !== "number" || typeof data.complete !== "boolean"
          || (data.processed > 0 && (!data.nextCursor || data.nextCursor === cursor))) {
          throw new Error(error ? safeRpcMessage(error) : "Der Bestandsabgleich wurde unterbrochen. Du kannst ihn fortsetzen.");
        }
        setCatalogProgress((count) => count + data.processed);
        if (data.complete) break;
        cursor = data.nextCursor;
        if (batchNumber === 999) throw new Error("Der Bestandsabgleich erreichte seine Sicherheitsgrenze. Bitte Status prüfen.");
      }
      await refreshCoverage();
      if (detail) void selectSpot(detail.spotId);
    } catch (error) {
      const failure = messageOf(error);
      await refreshCoverage();
      setCatalogError(failure);
    } finally {
      setCatalogBusy(false);
    }
  };

  const readDetail = async (id: string) => {
    if (!uuid.test(id)) throw new Error("Bitte eine gültige Spot-ID eingeben.");
    const { data, error } = await client.rpc<Detail>("world_product_authoring_detail_v1", { p_spot_id: id });
    if (error || !data || data.contractVersion !== "backyrd.world-knowledge.product-authoring-detail@1.0"
      || data.spotId !== id || data.status !== "approved" || !Array.isArray(data.actor?.allowedAttributeKeys)
      || !data.answers || !Array.isArray(data.openConflicts)
      || data.openConflicts.some(note => !note || typeof note.class !== "string"
        || (note.attributeKey !== null && typeof note.attributeKey !== "string")
        || !Array.isArray(note.reasonCodes) || note.reasonCodes.some(code => typeof code !== "string"))) {
      throw new Error(error ? safeRpcMessage(error) : "Der freigegebene Spot ist nicht verfügbar oder du bist nicht berechtigt.");
    }
    return data;
  };
  const selectSpot = async (id: string) => {
    if(scopedDraftDirty){setMessage("Bitte speichere den Angebotsentwurf oder verwirf ihn bewusst, bevor du den Spot wechselst.");setMessageIsError(false);return;}
    const sequence = ++loadSequence.current;
    setBusy(true);
    setMessage("");
    setDetail(null);
    try {
      const loaded = await readDetail(id);
      if (sequence !== loadSequence.current) return;
      setDetail(loaded);
      setSpotId(id);
      setStep(0);
      setAddressSelection(null);
    } catch (error) {
      if (sequence !== loadSequence.current) return;
      setMessage(messageOf(error));
      setMessageIsError(true);
    } finally {
      if (sequence === loadSequence.current) setBusy(false);
    }
  };
  useEffect(() => {
    if (!initialSpotId || initialSpotLoaded.current) return;
    initialSpotLoaded.current = true;
    setSpotPickerOpen(false);
    void selectSpot(initialSpotId);
  // The editor intentionally binds once to the route identity. Navigating to a
  // different spot creates a new page instance rather than silently switching
  // an in-progress draft.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSpotId]);
  const saveField = async (field: AuthoringField, knowledgeState: string, value: unknown, validUntil?: string) => {
    if (!detail || !detail.actor.allowedAttributeKeys.includes(field.attributeKey)) throw new Error("Dieses Feld ist nicht freigegeben.");
    const validated = validateAuthoringSubmission(field.attributeKey, knowledgeState, value);
    if (!validated.ok) throw new Error(validated.message);
    if (field.attributeKey === "state.current" && !validUntil) throw new Error("Der aktuelle Zustand benötigt ein Gültig-bis-Datum.");
    const key = `product-correction:${crypto.randomUUID()}`;
    const { data, error } = await client.rpc("world_product_save_and_publish_claim_v1", {
      p_spot_id: detail.spotId,
      p_attribute_key: field.attributeKey,
      p_knowledge_state: knowledgeState,
      p_value: validated.value,
      p_observed_at: new Date().toISOString(),
      p_valid_from: null,
      p_valid_until: validUntil ?? null,
      p_visibility: "PUBLIC",
      p_supersedes_claim_id: detail.answers[field.attributeKey]?.claimId ?? null,
      p_idempotency_key: key,
    });
    if (error) throw new Error(safeRpcMessage(error));
    const result = data as { manifestHash?: string } | null;
    if (!result?.manifestHash) throw new Error("Die Aktualisierung der Spotdaten konnte nicht bestätigt werden. Bitte lade den Spot neu.");
    const refreshed = await readDetail(detail.spotId);
    if (refreshed.manifest?.manifestHash !== result.manifestHash) throw new Error("Der Spot wurde inzwischen erneut bearbeitet. Bitte lade den Spot neu.");
    setDetail(refreshed);
    if (field.attributeKey === "experience.profile") {
      const persisted = refreshed.answers[field.attributeKey];
      if (persisted?.visibility === "SHADOW_HELD") {
        const notice="Das Angebotsprofil ist gespeichert, aber weiterhin zur Sicherheitsprüfung zurückgehalten und nicht öffentlich. Es wurde nicht freigegeben.";
        setMessage(notice);setMessageIsError(true);
        throw new Error(notice);
      }
      if (persisted?.visibility !== "PUBLIC") {
        const notice="Die öffentliche Speicherung des Angebotsprofils konnte nicht bestätigt werden. Bitte lade den Ort neu.";
        setMessage(notice);setMessageIsError(true);
        throw new Error(notice);
      }
      const stable = (input: unknown) => JSON.stringify(input, (_key, item: unknown) => item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);
      if (persisted?.knowledgeState !== knowledgeState || stable(persisted.value) !== stable(validated.value)) {
        throw new Error("Die gespeicherten Angebote konnten nicht vollständig zurückgelesen werden. Dein Entwurf bleibt erhalten. Bitte lade den Spot vor einem erneuten Versuch neu.");
      }
    }
    window.dispatchEvent(new Event("backyrd:spot-profile-updated"));
    const blocking = snapshotConflicts(refreshed).some((conflict) =>
      conflict.severity === "BLOCKING" && conflict.attributeKeys?.includes(field.attributeKey));
    const saveMessage = blocking
      ? surface === "OWNER"
        ? "Angabe gespeichert. Es gibt noch einen Widerspruch; bitte prüfe die Angaben und Belege."
        : "Angabe gespeichert. Der World-Reader zeigt für dieses Feld weiterhin einen echten Widerspruch; bitte prüfe die Belege."
      : surface === "OWNER"
        ? "Deine Angabe wurde gespeichert und mit dem aktuellen Spot-Wissen abgeglichen."
        : "Gespeichert. Das Spotprofil wurde aktualisiert.";
    if (blocking) { setMessage(saveMessage); setMessageIsError(true); } else showSaveSuccess(saveMessage);
  };
  const saveSelectedAddress = async () => {
    if (!detail || !addressSelection) return;
    const values: Array<[string, string | number]> = [
      ["location.address_line1", addressSelection.addressLine1],
      ["location.locality", addressSelection.locality],
      ["location.country_code", addressSelection.countryCode],
      ["location.latitude", addressSelection.latitude],
      ["location.longitude", addressSelection.longitude],
    ];
    if (!values.every(([key]) => detail.actor.allowedAttributeKeys.includes(key))) {
      setMessage("Für eine vollständige Adressübernahme fehlt die Berechtigung für mindestens ein Ortsfeld.");
      setMessageIsError(true);
      return;
    }
    setBusy(true);
    try {
      const changes = values.flatMap(([key, value]) => {
        const prior = detail.answers[key];
        return prior?.knowledgeState === "KNOWN_VALUE" && prior.value === value
          ? [] : [{ key, value, supersedesClaimId: prior?.claimId ?? null }];
      });
      if (changes.length) {
        const { data, error } = await client.rpc("world_product_save_and_publish_address_v1", {
          p_spot_id: detail.spotId,
          p_changes: changes,
          p_observed_at: new Date().toISOString(),
          p_idempotency_key: `product-address:${crypto.randomUUID()}`,
        });
        if (error) throw new Error(safeRpcMessage(error));
        const result = data as { manifestHash?: string } | null;
        const refreshed = await readDetail(detail.spotId);
        if (!result?.manifestHash || refreshed.manifest?.manifestHash !== result.manifestHash) {
          throw new Error("Die aktualisierte Adresse konnte nicht bestätigt werden. Bitte lade den Spot neu.");
        }
        setDetail(refreshed);
        window.dispatchEvent(new Event("backyrd:spot-profile-updated"));
      }
      setAddressSelection(null);
      showSaveSuccess("Adresse und Koordinaten gespeichert und im World-Reader geprüft.");
    } catch (error) {
      setMessage(messageOf(error));
      setMessageIsError(true);
    } finally {
      setBusy(false);
    }
  };
  const primaryCategory = detail?.answers["classification.primary_category"]?.value;
  const guidance = {placeTypes: detail?.answers["classification.place_types"]?.value, onsiteOfferings: detail?.answers["offering.onsite"]?.value};
  const careSteps = getSpotCareSteps(primaryCategory, guidance);
  const fieldsForStep = (id: string) => {
    if (id === "shared") return careSteps.find(item=>item.id===id)!.attributeKeys.flatMap(key=>AUTHORING_FIELDS.filter(field=>field.attributeKey===key));
    return getAuthoringFieldsForContext(id === "areas" ? "discovery" : id, typeof primaryCategory === "string" ? primaryCategory : undefined, guidance).filter(field => id !== "areas" || field.attributeKey === "experience.profile");
  };
  const visibleSteps = careSteps.filter(item=>item.id==="review"||!detail||fieldsForStep(item.id).some(field=>detail.actor.allowedAttributeKeys.includes(field.attributeKey))).sort((a,b)=>["discovery","areas","shared","basics","classification","review"].indexOf(a.id)-["discovery","areas","shared","basics","classification","review"].indexOf(b.id));
  const current = visibleSteps[Math.min(step,visibleSteps.length-1)]!;
  const known = Object.values(detail?.answers ?? {}).filter((answer) => answer.knowledgeState !== "UNKNOWN").length;
  const unknown = Object.values(detail?.answers ?? {}).filter((answer) => answer.knowledgeState === "UNKNOWN").length;
  const unresolved = snapshotConflicts(detail).filter((conflict) => conflict.severity === "BLOCKING").length;
  const reviewNotices = detail?.openConflicts.length ?? 0;
  const goToStep = (index: number, savedField?:string) => {
    if(Object.entries(fieldDrafts).some(([key,dirty])=>dirty&&key!==savedField)){setMessage("Du hast noch ungespeicherte Änderungen. Speichere die bearbeitete Angabe zuerst oder verwirf den Entwurf bewusst.");setMessageIsError(false);return;}
    setFieldTarget(null);
    setStep(Math.max(0, Math.min(visibleSteps.length - 1, index)));
    document.querySelector(".wk-product-app .wk-main")?.scrollIntoView({ behavior: surface === "OWNER" ? "auto" : "smooth", block: "start" });
  };
  const openField = (key:string) => {
    if(scopedDraftDirty){setMessage("Dein Entwurf ist noch nicht gespeichert. Speichere ihn zuerst oder verwirf ihn bewusst.");setMessageIsError(false);return;}
    const index=visibleSteps.findIndex(item=>item.attributeKeys.includes(key));
    if(index<0)return;
    goToStep(index);
    setFieldTarget({key});
  };
  const commonItems = commonSpotAuthoringFields(primaryCategory,guidance,detail?.answers??{},detail?.actor.allowedAttributeKeys??[]);
  const profileField = AUTHORING_FIELDS.find(field=>field.attributeKey==="experience.profile"&&detail?.actor.allowedAttributeKeys.includes(field.attributeKey));
  const renderFieldGroups = (items: AuthoringField[],renderOwnAnswer?:(attributeKey:string)=>ReactNode,common = false): ReactNode => (common
    ? commonFieldSections(items)
    : [...new Set(items.map(field => field.group))].map(group => ({id:group,title:group,description:"",fields:items.filter(field => field.group === group)}))
  ).map(section =>
    <section className={common ? "wk-group wk-common-section" : "wk-group"} key={section.id} data-common-section={common ? section.id : undefined} aria-labelledby={common ? `wk-common-${section.id}` : undefined}>
      {common ? <header className="wk-common-section-heading"><h3 id={`wk-common-${section.id}`}>{section.title}</h3><p>{section.description}</p></header> : <h3>{section.title}</h3>}
      {common && section.id === "location" && AddressPicker && detail?.actor.role === "ADMIN" && <div className="wk-address-assist"><h4>Adresse suchen</h4><AddressPicker disabled={busy} onSelect={setAddressSelection}/>{addressSelection && <><p>{addressSelection.addressLine1}, {addressSelection.locality}</p><button type="button" disabled={busy} onClick={()=>void saveSelectedAddress()}>Adresse und Position speichern</button><button type="button" className="wk-secondary" onClick={()=>setAddressSelection(null)}>Auswahl verwerfen</button></>}</div>}
      {section.fields.map((field) => {
      const editor = <FieldEditor field={field} answer={detail?.answers[field.attributeKey]}
        ownAnswerEditor={renderOwnAnswer?.(field.attributeKey)}
        existingAnswers={detail?.answers}
        onDraftChange={dirty=>markFieldDraft(field.attributeKey,dirty)}
        onContinue={()=>goToStep(visibleSteps.findIndex(item=>item.id===(current.id==="discovery"?"shared":current.id==="shared"?"basics":"review")),field.attributeKey)}
        experienceWorkspace="OFFERS"
        commonContent={field.attributeKey==="experience.profile"?renderOwnAnswer=><><h2>Gemeinsame Spotangaben</h2><p>Einmal für den gesamten Spot. Abweichungen gehören zum jeweiligen Angebot.</p>{renderFieldGroups(commonItems,renderOwnAnswer,true)}</>:undefined}
        navigationBlocked={Object.entries(fieldDrafts).some(([key,dirty])=>dirty&&key!=="experience.profile")}
        requestedField={fieldTarget}
        sharedFacilitiesManaged={detail?.actor.allowedAttributeKeys.includes("amenity.features")}
        referenceValue={field.attributeKey === "hours.kitchen" ? detail?.answers["hours.regular"]?.value : undefined}
        disabled={busy}
        disabledReason={busy ? "Ein anderer Spot wird gerade geladen." : undefined}
        onPrepareDiscovery={prepareDiscovery && detail ? (sourceText) => prepareDiscovery(detail.spotId, sourceText).then(draft => parseDiscoveryProfile(draft, false)) : undefined}
        onSave={(state, value, until) => saveField(field, state, value, until)}
        onError={(error) => { if (error) { setMessage(error); setMessageIsError(true); } }} />;
      const heldAnswer=detail?.answers[field.attributeKey];
      const heldReview=field.attributeKey==="experience.profile"?<HeldExperienceReview key={heldAnswer?.claimId} answer={heldAnswer} role={detail?.actor.role} canWrite={!busy&&!!detail?.actor.allowedAttributeKeys.includes(field.attributeKey)} onConfirm={()=>saveField(field,heldAnswer!.knowledgeState,heldAnswer!.value)}/>:null;
      return <div className="wk-field-with-usage" id={`wk-editor-${field.attributeKey}`} tabIndex={-1} key={`${detail?.spotId}:${field.attributeKey}`}>
        {heldReview}
        {field.control === "DISCOVERY_PROFILE" ? <section className="wk-source-preparation" aria-label="KI-Ausfüllhilfe"><button type="button" className="wk-secondary" aria-expanded={sourceHelpOpen} onClick={()=>{if(!scopedDraftDirty)setSourceHelpOpen(!sourceHelpOpen);else{setMessage("Speichere oder verwirf zuerst deinen Entwurf.");setMessageIsError(false);}}}>Aus öffentlichem Text vorbereiten (optional)</button><div hidden={!sourceHelpOpen}>{sourceHelpOpen&&editor}</div></section> : editor}
      </div>;
    })}</section>);


  return <div className="wk-app wk-product-app wk-studio wk-care">
    <header className="wk-header">
      <div><span className="wk-eyebrow">SPOTPROFIL</span><h1>{detail?.name ?? "Spots pflegen"}</h1><p>{detail?"Was macht diesen Spot aus?":"Wähle einen Spot, um loszulegen."}</p></div>
      {detail&&<button type="button" className="wk-secondary" onClick={()=>goToStep(visibleSteps.findIndex(item=>item.id==="review"))}>Prüfhinweise{unresolved+reviewNotices>0?` (${unresolved+reviewNotices})`:""}</button>}
    </header>
    {search && !initialSpotId && surface === "ADMIN" && <details className="wk-panel wk-catalog-details" aria-label="World-Bestandsabgleich">
      <summary><strong>Bestand im Wissensspeicher</strong><span>{coverage ? `${coverage.withClaims} von ${coverage.approved} Spots mit Claims · ${coverage.withSnapshots} Datenvorschauen` : "Bestandsstatus prüfen"}</span></summary>
      {coverage && <p>{coverage.withClaims} von {coverage.approved} freigegebenen Spots haben Claims; {coverage.withSnapshots} haben eine geprüfte Datenvorschau.</p>}
      <p>Der Erstabgleich übernimmt Namen und vorhandene Orte aus dem freigegebenen Spot-Bestand. Fehlende Orte sowie Hauptzweck und Kategorie bleiben ausdrücklich unbekannt. Bestehende Angaben werden nicht überschrieben; die übernommenen Angaben solltest du anschließend prüfen.</p>
      {coverage?.missingCity ? <p>{coverage.missingCity} Spots haben noch keinen Ort und benötigen eine manuelle Ergänzung.</p> : null}
      <button type="button" disabled={catalogBusy || !coverage?.authoringActive || (coverage.withClaims === coverage.approved && coverage.withSnapshots === coverage.approved)}
        onClick={() => void bootstrapCatalog()}>{catalogBusy ? `Abgleich läuft · ${catalogProgress} geprüft` : "Freigegebene Spots in World übernehmen"}</button>
      {coverage && !coverage.authoringActive && <p role="status">Die Spot-Pflege ist derzeit ausgeschaltet; der Bestand kann erst nach der separaten World-Freigabe übernommen werden.</p>}
      {catalogError && <p role="alert">{catalogError}</p>}
    </details>}
    <div className="wk-layout"><aside className="wk-sidebar">
      {!initialSpotId && <details className="wk-spot-picker" open={spotPickerOpen} onToggle={(event) => setSpotPickerOpen(event.currentTarget.open)}><summary><span>Spot auswählen</span><strong>{detail?.name ?? "Suche öffnen"}</strong></summary><div className="wk-spot-picker-content">
      {search ? <div className="wk-product-search">
        <form onSubmit={(event) => { event.preventDefault(); void findSpots(query); }}>
          <label>Spot nach Namen suchen<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name oder Ort" aria-label="Spot nach Namen suchen" autoComplete="off" /></label>
          <button type="submit" disabled={searchState === "LOADING"}>Suchen</button>
        </form>
        <small>Die Suche aktualisiert sich beim Tippen.</small>
        {searchState === "LOADING" && <p role="status">Spots werden geladen …</p>}
        {searchState === "BACKEND_NOT_PUBLISHED" && <p role="alert">World Knowledge hier noch nicht verfügbar.</p>}
        {searchState === "FORBIDDEN" && <p role="alert">Du bist für die Spot-Suche nicht berechtigt.</p>}
        {searchState === "UNAVAILABLE" && <p role="alert">Die Spot-Suche ist derzeit nicht erreichbar. Deine Eingabe bleibt erhalten.</p>}
        {searchState === "EMPTY" && <p role="status">Keine freigegebenen Spots zu dieser Suche gefunden.</p>}
        {searchState === "RESULTS" && <div className="wk-spot-list" aria-label="Gefundene Spots">
          {matches.map((spot) => <button type="button" className={spot.spotId === spotId ? "selected" : ""} key={spot.spotId} disabled={busy}
            onClick={() => void selectSpot(spot.spotId)}><strong>{spot.name}</strong><span>{spot.city ?? "Ort nicht angegeben"}</span></button>)}
          {hasMore && <p>Weitere Spots vorhanden – bitte die Suche verfeinern.</p>}
        </div>}
      </div> : <div className="wk-product-search"><label>Spot-ID<input className="wk-input" value={spotId} onChange={(event) => setSpotId(event.target.value)} /></label>
        <button type="button" disabled={busy} onClick={() => void selectSpot(spotId)}>Spot laden</button></div>}</div></details>}
    </aside>
    <main className="wk-main">{!detail ? <section className="wk-panel"><h2>Spot auswählen</h2><p>Suche deinen Spot nach Namen und öffne sein Profil.</p></section>
      : <section className="wk-panel wk-open-panel">
        {unresolved>0&&<p role="alert">{unresolved} Angaben mit Widerspruch. Sie werden bis zur Klärung nicht als gesichert ausgegeben.</p>}
        {current.id==="review"&&<section className="wk-review"><button type="button" className="wk-secondary" onClick={()=>goToStep(0)}>Zurück zur Bearbeitung</button><ProfileStatus detail={detail} onOpen={openField}/><p>{known} gespeicherte Angaben · {unknown} bewusst unbekannt · {reviewNotices} Prüfnotizen</p></section>}
        <div hidden={current.id==="review"}>{profileField?renderFieldGroups([profileField]):renderFieldGroups(commonItems)}</div>
      </section>}</main></div>
    {message && <div className={`wk-toast ${messageIsError ? "error" : "success"}`} role={messageIsError ? "alert" : "status"}>{message}
      <button type="button" aria-label="Meldung schließen" onClick={() => setMessage("")}>×</button></div>}
  </div>;
}

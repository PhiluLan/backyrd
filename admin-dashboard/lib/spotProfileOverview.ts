import { AUTHORING_FIELDS, PRIMARY_CATEGORIES, canonicalJson, formatPriceOptionsSummary, validateAuthoringSubmission, type AuthoringField, type PrimaryCategory } from '@backyrd/world-knowledge-core/browser';
import { commonSpotAuthoringFields } from '@backyrd/world-knowledge-authoring-ui/experience-authoring';
import { spotProfileStatus, type SpotProfileStatus } from './spotProfileStatus';
export const SPOT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export type CatalogueSpot = {
    spot_id: string;
    name: string;
    city: string | null;
    status: string | null;
};
export type ProfileAnswer = {
    claimId: string;
    knowledgeState: string;
    value: unknown;
    visibility: string;
    validUntil?: string | null;
};
export type ProfileDetail = {
    contractVersion: string;
    spotId: string;
    name: string;
    status: string;
    actor: {
        role: string;
        allowedAttributeKeys: string[];
    };
    answers: Record<string, ProfileAnswer>;
    manifest: null | {
        manifestHash: string;
    };
};
export type ProfileOverviewRow = {
    id: string;
    name: string;
    city: string | null;
    status: string | null;
    category: PrimaryCategory | null;
    placeTypes: string[];
    available: boolean;
    profile: SpotProfileStatus | null;
    missing: {
        key: string;
        label: string;
    }[];
    image: 'chosen' | 'placeholder' | 'missing' | 'unavailable';
    checkedAt: string;
    error?: string;
};
export function profileDetail(value: unknown, id: string): ProfileDetail {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw Error('Profil konnte nicht geprüft werden.');
    const r = value as Record<string, unknown>, a = r.actor as Record<string, unknown> | undefined;
    if (r.contractVersion !== 'backyrd.world-knowledge.product-authoring-detail@1.0' || r.spotId !== id || typeof r.name !== 'string' || typeof r.status !== 'string' || !a || a.role !== 'ADMIN' || !Array.isArray(a.allowedAttributeKeys) || !a.allowedAttributeKeys.every(k => typeof k === 'string') || !r.answers || typeof r.answers !== 'object' || Array.isArray(r.answers))
        throw Error('Profil konnte nicht geprüft werden.');
    for (const answer of Object.values(r.answers))
        if (!answer || typeof answer !== 'object' || !('claimId' in answer) || typeof answer.claimId !== 'string' || !('knowledgeState' in answer) || typeof answer.knowledgeState !== 'string' || !('visibility' in answer) || typeof answer.visibility !== 'string' || !('value' in answer))
            throw Error('Profilantwort ist unvollständig.');
    if (r.manifest !== null && (!r.manifest || typeof r.manifest !== 'object' || !('manifestHash' in r.manifest) || typeof r.manifest.manifestHash !== 'string'))
        throw Error('Profilstand ist unvollständig.');
    return r as ProfileDetail;
}
export function currentCategory(detail: ProfileDetail): PrimaryCategory | null {
    const a = detail.answers['classification.primary_category'];
    return a?.visibility === 'PUBLIC' && (!a.validUntil || Date.parse(a.validUntil) > Date.now()) && a.knowledgeState === 'KNOWN_VALUE' && (PRIMARY_CATEGORIES as readonly unknown[]).includes(a.value) ? a.value as PrimaryCategory : null;
}
export function imageKind(value: string | null): ProfileOverviewRow['image'] { return !value?.trim() ? 'missing' : /(?:^|\/)bulk-placeholders\//.test(value) ? 'placeholder' : 'chosen'; }
export function profileQuestion(id:string,label:string):{key:string;label:string} {
 const scoped=id.startsWith('offer:')||id.startsWith('area:');
 return {key:scoped?`${id.split(':')[0]}:${id.split(':').slice(2).join(':')}`:id,label:scoped?`${id.startsWith('offer:')?'Angebot':'Bereich'}: ${label.split(': ').slice(1).join(': ')||label}`:label};
}
export function overviewRow(spot: CatalogueSpot, detail: ProfileDetail | null, header: string | null | undefined, now = new Date().toISOString()): ProfileOverviewRow {
    const base = { id: spot.spot_id, name: spot.name, city: spot.city, status: spot.status, category: detail ? currentCategory(detail) : null, placeTypes: detail?.answers['classification.place_types']?.visibility === 'PUBLIC' && Array.isArray(detail.answers['classification.place_types'].value) ? detail.answers['classification.place_types'].value.filter((v): v is string => typeof v === 'string') : [], image: header === undefined ? 'unavailable' as const : imageKind(header), checkedAt: now };
    if (!detail)
        return { ...base, available: false, profile: null, missing: [], error: 'Profilstand konnte nicht geprüft werden.' };
    try {
        const profile = spotProfileStatus(detail, spot.spot_id, Date.parse(now));
        return { ...base, available: !!profile.completeness, profile, missing: profile.completeness?.sections.flatMap(section => section.checks.filter(c => !c.complete).map(c => profileQuestion(c.id,c.label))) ?? [] };
    }
    catch {
        return { ...base, available: false, profile: null, missing: [], error: 'Profilstand konnte nicht sicher ausgewertet werden.' };
    }
}
// Identity and whole offer/room documents must never be assigned as a shared template.
const excluded = new Set(['identity.name', 'location.address_line1', 'location.latitude', 'location.longitude', 'classification.primary_category', 'classification.place_types', 'experience.profile', 'discovery.profile', 'description.discovery_source']);
export const BULK_FIELDS = AUTHORING_FIELDS.filter(f => !excluded.has(f.attributeKey) && !f.attributeKey.startsWith('location.') && !f.attributeKey.startsWith('contact.') && !f.attributeKey.startsWith('description.'));
export function applicableBulkField(detail: ProfileDetail, key: string): AuthoringField | undefined {
    if (!BULK_FIELDS.some(f => f.attributeKey === key))
        return;
    return commonSpotAuthoringFields(currentCategory(detail), { placeTypes: detail.answers['classification.place_types']?.value, onsiteOfferings: detail.answers['offering.onsite']?.value }, detail.answers, detail.actor.allowedAttributeKeys).find(f => f.attributeKey === key);
}
export type BulkChange = {
    kind: 'FIELD';
    attributeKey: string;
    knowledgeState: string;
    value: unknown;
    validUntil: string | null;
    mode: 'MISSING' | 'REPLACE';
} | {
    kind: 'IMAGE';
    path: string;
    url: string;
    placeholder: boolean;
    mode: 'MISSING' | 'REPLACE';
};
export function bulkChange(input: unknown): BulkChange {
    if (!input || typeof input !== 'object' || Array.isArray(input))
        throw Error('Bitte eine Änderung auswählen.');
    const r = input as Record<string, unknown>;
    if (!['MISSING', 'REPLACE'].includes(String(r.mode)))
        throw Error('Bitte auswählen, wie vorhandene Angaben behandelt werden.');
    if (r.kind === 'FIELD') {
        if (typeof r.attributeKey !== 'string' || !BULK_FIELDS.some(f => f.attributeKey === r.attributeKey) || typeof r.knowledgeState !== 'string')
            throw Error('Dieses Feld ist nicht für Massenänderungen verfügbar.');
        const parsed = validateAuthoringSubmission(r.attributeKey, r.knowledgeState, r.value);
        if (!parsed.ok)
            throw Error(parsed.message);
        if (r.validUntil !== null && (typeof r.validUntil !== 'string' || !Number.isFinite(Date.parse(r.validUntil)) || Date.parse(r.validUntil) <= Date.now()))
            throw Error('Bitte ein zukünftiges Gültig-bis-Datum wählen.');
        if (r.attributeKey === 'state.current' && !r.validUntil)
            throw Error('Der vorübergehende Zustand braucht ein Ablaufdatum.');
        return { kind: 'FIELD', attributeKey: r.attributeKey, knowledgeState: r.knowledgeState, value: parsed.value, validUntil: r.validUntil as string | null, mode: r.mode as 'MISSING' | 'REPLACE' };
    }
    if (r.kind === 'IMAGE' && typeof r.path === 'string' && typeof r.url === 'string' && typeof r.placeholder === 'boolean' && /^(bulk-placeholders|bulk-images)\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(r.path) && r.path.startsWith(r.placeholder ? 'bulk-placeholders/' : 'bulk-images/'))
        return { kind: 'IMAGE', path: r.path, url: r.url, placeholder: r.placeholder, mode: r.mode as 'MISSING' | 'REPLACE' };
    throw Error('Die Bildauswahl ist ungültig.');
}
export type BulkExpected = {
    claimId: string | null;
    categoryClaimId: string | null;
    manifestHash: string | null;
    header: string | null;
};
export type BulkPreviewRow = {
    id: string;
    name: string;
    action: 'APPLY' | 'SKIP';
    reason: string;
    before: string;
    after: string;
    token?: string;
};
const labels=new Map(AUTHORING_FIELDS.flatMap(f=>f.allowedValues.map(v=>[v.value,v.label] as const)));
const days:Record<string,string>={MONDAY:'Mo',TUESDAY:'Di',WEDNESDAY:'Mi',THURSDAY:'Do',FRIDAY:'Fr',SATURDAY:'Sa',SUNDAY:'So'};
const properties:Record<string,string>={mode:'Regel',conditions:'Bedingungen',policy:'Regel',minimumAge:'Mindestalter',maximumAge:'Höchstalter',accompaniment:'Begleitung',appliesFromTime:'Gilt ab',days:'Tage',area:'Bereich',event:'Veranstaltung',notes:'Hinweis',text:'Hinweis',status:'Status',amount:'Betrag',currency:'Währung',min:'Von',max:'Bis',reason:'Grund',requirement:'Reservierung',fee:'Gebühr',type:'Art',from:'Ab',to:'Bis',minAge:'Mindestalter',maxAge:'Höchstalter'};
function text(v:unknown,key?:string):string {
 if(v===null||v===undefined)return 'Keine Angabe';
 if(typeof v==='boolean')return v?'Ja':'Nein';
 if(typeof v==='string')return labels.get(v)??days[v]??v;
 if(typeof v==='number')return String(v);
 if(key==='operation.price_options')return formatPriceOptionsSummary(v);
 if(Array.isArray(v))return v.map(item=>text(item)).join(' · ')||'Keine Einträge';
 if(typeof v==='object'){
  const r=v as Record<string,unknown>;
  if(typeof r.day==='string'&&Array.isArray(r.intervals))return `${days[r.day]??r.day}: ${r.intervals.length?r.intervals.map(i=>{const t=i as Record<string,unknown>;return `${t.start}–${t.end}`;}).join(', '):'geschlossen'}`;
  return Object.entries(r).filter(([k,value])=>k!=='contractVersion'&&value!==null&&value!==''&&(!Array.isArray(value)||value.length)).map(([k,value])=>`${properties[k]??k}: ${text(value)}`).join(' · ')||'Keine Angabe';
 }
 return String(v);
}
export function planBulkSpot(detail: ProfileDetail, header: string | null, change: BulkChange, now = Date.now()): {
    action: 'APPLY' | 'SKIP';
    reason: string;
    expected: BulkExpected;
    before: string;
    after: string;
} {
    const answer = change.kind === 'FIELD' ? detail.answers[change.attributeKey] : undefined;
    const expected = { claimId: answer?.claimId ?? null, categoryClaimId: detail.answers['classification.primary_category']?.claimId ?? null, manifestHash: detail.manifest?.manifestHash ?? null, header };
    const base = { expected, before: change.kind === 'FIELD' ? answer?.visibility === 'PUBLIC' ? text(answer.value,change.kind==='FIELD'?change.attributeKey:undefined) : answer ? 'Zur Prüfung zurückgehalten' : 'Keine Angabe' : header ? imageKind(header)==='placeholder'?'Platzhalter vorhanden':'Titelbild vorhanden' : 'Kein Titelbild', after: change.kind === 'FIELD' ? text(change.value,change.attributeKey) : change.placeholder ? 'Gemeinsames Platzhalterbild' : 'Gemeinsames Titelbild' };
    if (change.kind === 'FIELD') {
        if (!applicableBulkField(detail, change.attributeKey))
            return { ...base, action: 'SKIP', reason: 'Diese Frage passt nicht zum aktuellen Spotprofil.' };
        if (answer && answer.visibility !== 'PUBLIC')
            return { ...base, action: 'SKIP', reason: 'Diese Angabe ist nicht öffentlich freigegeben und wird nicht ersetzt.' };
        if (answer && canonicalJson([answer.knowledgeState, answer.value, answer.validUntil ?? null]) === canonicalJson([change.knowledgeState, change.value, change.validUntil]))
            return { ...base, action: 'SKIP', reason: 'Bereits so gespeichert.' };
        const answered = answer && ['KNOWN_VALUE', 'KNOWN_TRUE', 'KNOWN_FALSE'].includes(answer.knowledgeState) && (!answer.validUntil || Date.parse(answer.validUntil) > now);
        if (change.mode === 'MISSING' && answered)
            return { ...base, action: 'SKIP', reason: 'Vorhandene Angabe bleibt erhalten.' };
    }
    else if (header === change.url || header === change.path)
        return { ...base, action: 'SKIP', reason: 'Dieses Titelbild ist bereits gewählt.' };
    else if (change.mode === 'MISSING' && header?.trim())
        return { ...base, action: 'SKIP', reason: 'Vorhandenes Titelbild bleibt erhalten.' };
    return { ...base, action: 'APPLY', reason: change.mode === 'REPLACE' ? 'Wird ausdrücklich ersetzt.' : 'Fehlende Angabe wird ergänzt.' };
}

/** Count Spots, not offers; every applicable offer must answer the question. */
export function profileQuestionCoverage(rows:readonly ProfileOverviewRow[]) {
        const counts=new Map<string,{label:string;count:number;answered:number;total:number}>();
        for(const row of rows){
            const questions=new Map<string,{label:string;complete:boolean}>();
            for(const section of row.profile?.completeness?.sections??[])for(const check of section.checks){
                const question=profileQuestion(check.id,check.label),prior=questions.get(question.key);
                questions.set(question.key,{label:question.label,complete:check.complete&&(prior?.complete??true)});
            }
            for(const [key,question] of questions){const prior=counts.get(key);counts.set(key,{label:question.label,total:(prior?.total??0)+1,answered:(prior?.answered??0)+(question.complete?1:0),count:(prior?.count??0)+(question.complete?0:1)});}
        }
        return [...counts].sort((a,b)=>b[1].count-a[1].count||a[1].label.localeCompare(b[1].label,'de'));

}

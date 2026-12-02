'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAdminWorkspacePreferences } from '@/lib/adminWorkspacePreferences';
import { DEFAULT_COLUMNS, EMPTY_VIEWS, SPOT_COLUMNS, parseColumns, parseSpotViews, type SpotViewFilters } from '@/lib/spotWorkspaceViews';
import Image from 'next/image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AUTHORING_FIELDS, PRIMARY_CATEGORIES, PRIMARY_CATEGORY_LABELS, type PrimaryCategory } from '@backyrd/world-knowledge-core/browser';
import { FieldInput } from '@backyrd/world-knowledge-authoring-ui';
import '@backyrd/world-knowledge-authoring-ui/styles.css';
import { supabase } from '@/lib/supabaseClient';
import { recoverWorldKnowledgeSession } from '@/lib/worldKnowledgeSession';
import { loadAllSpotPages } from '@/lib/spotListFilters';
import { BULK_FIELDS, bulkChange, profileQuestionCoverage, type BulkChange, type BulkPreviewRow, type CatalogueSpot, type ProfileOverviewRow } from '@/lib/spotProfileOverview';
import { validateSpotPhoto } from '@/lib/spotMediaUpload';
import styles from './profile.module.css';
type Result = {
    status: string;
    message?: string;
    replayed?: boolean;
};
type Catalogue = {
    spots: (CatalogueSpot & {
        primary_category?: PrimaryCategory | null;
    })[];
    summary: {
        spots: number;
    };
};
async function post<T>(body: unknown, signal?: AbortSignal): Promise<T> {
    const send = async (refresh: boolean) => { const session = await recoverWorldKnowledgeSession(supabase.auth, refresh); return fetch('/api/admin/spot-profile-operations', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body), signal }); };
    let response = await send(false);
    if (response.status === 401)
        response = await send(true);
    const data = await response.json();
    if (!response.ok)
        throw Error(data.error ?? 'Die Prüfung ist fehlgeschlagen.');
    return data as T;
}
const categoryLabel = (value: PrimaryCategory | null) => value ? PRIMARY_CATEGORY_LABELS[value].de : 'Ohne Kategorie';
const complete = (row: ProfileOverviewRow) => row.available && row.profile?.state === 'available' && row.profile.completeness?.percent === 100;
const imageLabel = { chosen: 'Titelbild gewählt', placeholder: 'Platzhalter', missing: 'Ohne Titelbild', unavailable: 'Bild nicht geprüft' };
export default function ProfileStatusPage() {
    const params = useSearchParams();
    const [rows, setRows] = useState<ProfileOverviewRow[]>([]), [total, setTotal] = useState<number | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(''), [revision, setRevision] = useState(0);
    const [search, setSearch] = useState(''), [category, setCategory] = useState('all'), [placeType, setPlaceType] = useState('all'), [state, setState] = useState(params.get('state')==='missing'?'missing':'all'), [image, setImage] = useState(params.get('image')==='missing'?'missing':'all'), [missing, setMissing] = useState<string[]>([]), [match, setMatch] = useState('any');
    const [selected, setSelected] = useState<Set<string>>(new Set()), [editor, setEditor] = useState(false), [field, setField] = useState('IMAGE'), [mode, setMode] = useState<'MISSING' | 'REPLACE'>('MISSING'), [draft, setDraft] = useState<BulkChange | null>(null), [file, setFile] = useState<File | null>(null), [previewUrl, setPreviewUrl] = useState('');
    const [preview, setPreview] = useState<BulkPreviewRow[]>([]), [results, setResults] = useState<Record<string, Result>>({}), [busy, setBusy] = useState(false), [notice, setNotice] = useState(''), [operation, setOperation] = useState('');
    const views = useAdminWorkspacePreferences('spot-views', EMPTY_VIEWS, parseSpotViews);
    const columns = useAdminWorkspacePreferences('spot-columns', DEFAULT_COLUMNS, parseColumns);
    const [viewName, setViewName] = useState('');
    const [activeView, setActiveView] = useState('');
    function applyView(filters: SpotViewFilters, id: string) {
        setSearch(filters.search); setCategory(filters.category); setPlaceType(filters.placeType);
        setState(filters.state); setImage(filters.image); setMissing(filters.missing); setMatch(filters.match);
        setActiveView(id);
    }
    const running = useRef(false);
    const [pagination,setPagination]=useState({key:'',page:0});
    const uploaded=useRef<{file:File;change:Extract<BulkChange,{kind:'IMAGE'}>}|null>(null);
    useEffect(() => {
        const controller = new AbortController();
        let active = true;
        void (async () => {
            setLoading(true);
            setRows([]);
            setTotal(null);
            setError('');
            try {
                const catalogue = await loadAllSpotPages<Catalogue>(async (offset) => { const r = await supabase.rpc('admin_spots_intelligence_v1', { p_from: new Date(Date.now() - 86400000 * 30).toISOString(), p_to: new Date().toISOString(), p_limit: 2000, p_offset: offset, p_search: null }).abortSignal(controller.signal); if (r.error)
                    throw Error('Die Spotliste konnte nicht geladen werden.'); return r.data as Catalogue; });
                if (!active)
                    return;
                setTotal(catalogue.spots.length);
                let cursor = 0;
                await Promise.all(Array.from({ length: 3 }, async () => { while (cursor < catalogue.spots.length && active) {
                    const batch = catalogue.spots.slice(cursor, cursor += 25);
                    const data = await post<{
                        rows: ProfileOverviewRow[];
                    }>({ action: 'status', ids: batch.map(s => s.spot_id) }, controller.signal);
                    if (active)
                        setRows(prev => [...prev, ...data.rows.map(r => ({ ...r, category: r.available ? r.category : batch.find(s => s.spot_id === r.id)?.primary_category ?? null }))]);
                } }));
            }
            catch (cause) {
                if (active)
                    setError(cause instanceof Error ? cause.message : 'Die Profile konnten nicht geprüft werden.');
            }
            finally {
                if (active)
                    setLoading(false);
            }
        })();
        return () => { active = false; controller.abort(); };
    }, [revision]);
    useEffect(() => () => { if (previewUrl)
        URL.revokeObjectURL(previewUrl); }, [previewUrl]);
    const scopeRows=useMemo(()=>rows.filter(r=>(category==='all'||(r.category??'none')===category)&&(placeType==='all'||r.placeTypes.includes(placeType))&&(!search||`${r.name} ${r.city??''}`.toLocaleLowerCase('de-CH').includes(search.toLocaleLowerCase('de-CH')))),[rows,category,placeType,search]);
    const facets=useMemo(()=>profileQuestionCoverage(scopeRows),[scopeRows]);
    const [showAllQuestions,setShowAllQuestions]=useState(false);
    const filtered=useMemo(()=>scopeRows.filter(r=>(state==='all'||(state==='complete'?complete(r):state==='missing'?r.available&&!complete(r):!r.available))&&(image==='all'||r.image===image)&&(!missing.length||(match==='all'?missing.every(k=>r.missing.some(m=>m.key===k)):missing.some(k=>r.missing.some(m=>m.key===k))))).sort((a,b)=>a.name.localeCompare(b.name,'de')),[scopeRows,state,image,missing,match]);
    const filterKey=JSON.stringify([search,category,placeType,state,image,missing,match]);
    const page=Math.min(pagination.key===filterKey?pagination.page:0,Math.max(0,Math.ceil(filtered.length/25)-1));
    const visibleRows=filtered.slice(page*25,page*25+25);
    const checked = rows.filter(r => r.available).length, ready = !loading && !error && total !== null && rows.length === total;
    const selectedRows = rows.filter(r => selected.has(r.id)), eligible = filtered.filter(r => r.available);
    const activeField = BULK_FIELDS.find(f => f.attributeKey === field);
    const invalidate = useCallback(() => { setPreview([]); setResults({}); setOperation(''); setNotice(''); }, []);
    const onDraftChange = useCallback(() => {
        setDraft(null);
        invalidate();
    }, [invalidate]);
    function openBulk(imageOnly = false) {
        const nextField=imageOnly?'IMAGE':field==='IMAGE'?BULK_FIELDS[0].attributeKey:field;
        if(nextField!==field){setField(nextField);setDraft(null);invalidate();}
        setEditor(true);
        window.setTimeout(() => document.getElementById('bulk-editor')?.scrollIntoView({ block: 'start' }), 0);
    }
    useEffect(() => { if (editor)
        document.getElementById('bulk-editor')?.scrollIntoView({ behavior: 'instant', block: 'start' }); }, [editor]);
    function toggle(id: string) { invalidate(); setSelected(prev => { const next = new Set(prev); if (next.has(id))
        next.delete(id);
    else
        next.add(id); return next; }); }
    async function buildPreview() {
        if (running.current)
            return;
        running.current = true;
        setBusy(true);
        setError('');
        invalidate();
        try {
            if (!selected.size || selected.size > 1000)
                throw Error('Bitte zwischen 1 und 1’000 Spots auswählen.');
            let change: BulkChange;
            if (field === 'IMAGE') {
                if (!file)
                    throw Error('Bitte zuerst ein Bild auswählen.');
                validateSpotPhoto(file);
                if(uploaded.current?.file===file){change={...uploaded.current.change,mode};}
                else {
                const session = await recoverWorldKnowledgeSession(supabase.auth);
                if (!session.user?.id)
                    throw Error('Bitte neu anmelden.');
                const path = `bulk-placeholders/${session.user.id}/${crypto.randomUUID()}.${({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[file.type]}`;
                const upload = await supabase.storage.from('spot-photos').upload(path, file, { upsert: false, contentType: file.type });
                if (upload.error)
                    throw Error('Das Bild konnte nicht hochgeladen werden.');
                change = { kind: 'IMAGE', path, url: supabase.storage.from('spot-photos').getPublicUrl(path).data.publicUrl, placeholder: true, mode };
                uploaded.current={file,change};
                }

            }
            else {
                if (!draft || draft.kind !== 'FIELD' || draft.attributeKey !== field)
                    throw Error('Bitte die Angabe zuerst übernehmen.');
                change = bulkChange({ ...draft, mode });
            }
            const op = crypto.randomUUID(), ids = [...selected], output: BulkPreviewRow[] = [];
            setOperation(op);
            for (let i = 0; i < ids.length; i += 25) {
                const data = await post<{
                    rows: BulkPreviewRow[];
                }>({ action: 'preview', ids: ids.slice(i, i + 25), operation: op, change });
                output.push(...data.rows);
            }
            setPreview(output);
            setNotice('Vorschau bereit. Noch kein Spot wurde verändert.');
        }
        catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Die Vorschau konnte nicht erstellt werden.');
        }
        finally {
            running.current = false;
            setBusy(false);
        }
    }
    async function apply() {
        if (running.current)
            return;
        running.current = true;
        setBusy(true);
        setError('');
        setNotice('Änderungen werden einzeln geprüft und gespeichert.');
        try {
            const tasks = preview.filter(r => r.token && r.action === 'APPLY' && (!results[r.id] || results[r.id].status === 'ERROR'));
            let cursor = 0;
            const changed:string[]=[];
            await Promise.all(Array.from({ length: 2 }, async () => { while (cursor < tasks.length) {
                const row = tasks[cursor++];
                let result: Result;
                try {
                    result = await post<Result>({ action: 'apply', token: row.token });
                    if (!['APPLIED', 'HELD', 'SKIPPED', 'CONFLICT'].includes(result.status))
                        throw Error('Speicherung nicht bestätigt.');
                }
                catch (cause) {
                    result = { status: 'ERROR', message: cause instanceof Error ? cause.message : 'Nicht bestätigt.' };
                }
                if(['APPLIED','HELD'].includes(result.status))changed.push(row.id);
                setResults(prev => ({ ...prev, [row.id]: result }));
            } }));
            try {
                for(let i=0;i<changed.length;i+=25){
                    const fresh=await post<{rows:ProfileOverviewRow[]}>({action:'status',ids:changed.slice(i,i+25)});
                    const updates=new Map(fresh.rows.map(row=>[row.id,row]));
                    setRows(previous=>previous.map(row=>updates.get(row.id)??row));
                }
            }catch{setError('Die Änderungen sind verarbeitet. Der Profilstand konnte nicht aktualisiert werden. Bitte „Neu prüfen“ nutzen.');}
            setNotice('Durchlauf beendet. Das Ergebnis steht bei jedem Spot. „Gespeichert“ bestätigt die Änderung zum Zeitpunkt dieses Durchlaufs.');
        }
        finally {
            running.current = false;
            setBusy(false);
        }
    }
    const resultLabels: Record<string, string> = { APPLIED: 'Gespeichert', HELD: 'Gespeichert, noch in Prüfung', CONFLICT: 'Profil verändert – neu prüfen', SKIPPED: 'Übersprungen', ERROR: 'Nicht bestätigt' };
    return <div className={styles.page}>
  <header className={styles.heading}><div><span>Spots · Profilpflege</span><h1>Was fehlt noch?</h1><p>Sieh, welche Angaben gepflegt sind, finde Lücken und ergänze mehrere Spots zusammen.</p></div><button disabled={busy || loading} onClick={() => { invalidate(); setSelected(new Set()); setRevision(r => r + 1); }}>Neu prüfen</button></header>
  <div className={styles.explanation}><strong>Vollständig heißt: beantwortet.</strong> Es zählen die passenden Fragen des Spots, seiner Angebote und Bereiche. Bilder stehen separat. Nicht prüfbar bedeutet nicht leer.</div>
  <p role="status" aria-live="polite">{loading ? `Profile werden geprüft: ${rows.length} von ${total ?? '…'}. Zahlen sind vorläufig.` : `${rows.length} von ${total ?? '…'} Profilen geprüft · ${checked} auswertbar.`}</p>
  {error && <div role="alert" className={styles.error}>{error}</div>}
  <section className={styles.stats} aria-label="Profilstand">
   {[[rows.filter(complete).length, 'Vollständig beantwortet', 'complete'], [rows.filter(r => r.available && !complete(r)).length, 'Mit offenen Angaben', 'missing'], [rows.length - checked, 'Nicht auswertbar', 'unavailable']].map(([n, label, value]) => <button key={value} onClick={() => setState(String(value))}><strong>{n}</strong><span>{label}</span></button>)}
   <button onClick={() => { setImage('missing'); setState('all'); }}><strong>{rows.filter(r => r.image === 'missing').length}</strong><span>Ohne Titelbild</span></button>
   <button onClick={() => { setImage('placeholder'); setState('all'); }}><strong>{rows.filter(r => r.image === 'placeholder').length}</strong><span>Mit Platzhalter</span></button>
  </section>
  <section className={styles.panel} aria-label="Gespeicherte Ansichten"><h2>Deine Ansichten</h2><p>Filter und Listenangaben bleiben für dein Admin-Konto in diesem Browser gespeichert. Eine Ansicht verändert keine Spots und übernimmt keine Auswahl.</p>
   <div className={styles.chips}><button onClick={() => applyView({search:'',category:'all',placeType:'all',state:'all',image:'all',missing:[],match:'any'}, '')}>Alle Spots</button>{views.value.map(view => <button key={view.id} aria-pressed={activeView===view.id&&JSON.stringify(view.filters)===JSON.stringify({search,category,placeType,state,image,missing,match})} onClick={() => applyView(view.filters,view.id)}>{view.name}</button>)}</div>
   <div className={styles.saveView}><label>Name der Ansicht<input value={viewName} maxLength={60} onChange={e=>setViewName(e.target.value)} placeholder="Zum Beispiel: Restaurants ohne Bild" /></label><button disabled={!views.ready || !viewName.trim() || views.value.length>=20} onClick={()=>{const id=crypto.randomUUID();if(views.save([...views.value,{id,name:viewName.trim(),filters:{search,category,placeType,state,image,missing,match}}])){setActiveView(id);setViewName('');}}}>Aktuelle Filter speichern</button>{activeView && views.value.some(v=>v.id===activeView) && <button onClick={()=>{if(views.save(views.value.filter(v=>v.id!==activeView)))setActiveView('');}}>Ansicht löschen</button>}</div>
   {views.value.length>=20 && <p>Bis zu 20 Ansichten. Lösche eine Ansicht, um eine neue zu speichern.</p>}{views.warning && <p role="alert">{views.warning}</p>}
  </section>
  <section className={styles.panel} aria-label="Spots filtern"><h2>Finde die richtigen Spots</h2><div className={styles.filters}>
   <label>Spot oder Stadt<input value={search} onChange={e => setSearch(e.target.value)} placeholder="Name oder Stadt suchen"/></label>
   <label>Kategorie<select value={category} onChange={e => setCategory(e.target.value)}><option value="all">Alle Kategorien</option>{PRIMARY_CATEGORIES.map(c => <option key={c} value={c}>{PRIMARY_CATEGORY_LABELS[c].de} ({rows.filter(r => r.category === c).length})</option>)}<option value="none">Ohne Kategorie</option></select></label>
   <label>Ortstyp<select value={placeType} onChange={e => setPlaceType(e.target.value)}><option value="all">Alle Ortstypen</option>{AUTHORING_FIELDS.find(f => f.attributeKey === 'classification.place_types')?.allowedValues.filter(t => rows.some(r => r.placeTypes.includes(t.value))).map(t => <option key={t.value} value={t.value}>{t.label} ({rows.filter(r => r.placeTypes.includes(t.value)).length})</option>)}</select></label>
   <label>Profilstand<select value={state} onChange={e => setState(e.target.value)}><option value="all">Alle Profile</option><option value="complete">Vollständig beantwortet</option><option value="missing">Offene Angaben</option><option value="unavailable">Nicht auswertbar</option></select></label>
   <label>Titelbild<select value={image} onChange={e => setImage(e.target.value)}><option value="all">Alle Bilder</option>{Object.entries(imageLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
   <label>Fehlende Angabe hinzufügen<select value="" onChange={e => { if (e.target.value && !missing.includes(e.target.value))
        setMissing([...missing, e.target.value]); }}><option value="">Angabe auswählen</option>{facets.map(([key, f]) => <option key={key} value={key}>{f.label} ({f.count})</option>)}</select></label>
  </div>{!!missing.length && <div className={styles.chips}>{missing.map(key => <button key={key} onClick={() => setMissing(missing.filter(m => m !== key))}>{facets.find(([k]) => k === key)?.[1].label ?? key} ×</button>)}<label><select aria-label="Fehlende Angaben kombinieren" value={match} onChange={e => setMatch(e.target.value)}><option value="any">Mindestens eine fehlt</option><option value="all">Alle ausgewählten fehlen</option></select></label></div>}</section>
  <section className={styles.panel} aria-label="Angaben im Überblick"><h2>Welche Angaben sind gepflegt?</h2><p>Für die auswertbaren Spots in deinem Kategorie-, Ortstyp- und Suchfilter. Bei Angeboten zählt ein Spot als ausgefüllt, wenn die Angabe bei allen passenden Angeboten beantwortet ist.</p><div className={styles.coverageTable}><div className={styles.coverageHead}><span>Angabe</span><span>Ausgefüllt</span><span>Fehlt</span></div>{(showAllQuestions?facets:facets.slice(0,6)).map(([key,f])=><div className={styles.coverageRow} key={key}><strong>{f.label}</strong><span>{f.answered} von {f.total}</span><button disabled={!f.count} onClick={()=>{setMissing([key]);setState('all');setImage('all');}}>{f.count} Spots</button></div>)}</div>{facets.length>6&&<button onClick={()=>setShowAllQuestions(v=>!v)}>{showAllQuestions?'Weniger Angaben anzeigen':`Alle ${facets.length} Angaben anzeigen`}</button>}{!facets.length&&<p>Noch keine auswertbaren Angaben in diesem Filter.</p>}</section>
  <div className={styles.listTools}><button disabled={!ready || busy || !eligible.length} onClick={() => { invalidate(); setSelected(new Set([...selected, ...eligible.map(r => r.id)])); }}>Alle {eligible.length} passenden auswählen</button><fieldset className={styles.columnOptions}><legend>In der Liste anzeigen</legend>{SPOT_COLUMNS.map(([key,label])=><label key={key}><input type="checkbox" checked={columns.value.includes(key)} disabled={!columns.ready} onChange={()=>columns.save(columns.value.includes(key)?columns.value.filter(c=>c!==key):[...columns.value,key])}/>{label}</label>)}</fieldset>{columns.warning&&<p role="alert">{columns.warning}</p>}</div>
  {selected.size>0 && !editor && <section className={`${styles.selection} ${styles.actionBar}`} aria-label="Aktionen für ausgewählte Spots"><strong role="status">{selected.size} {selected.size===1?'Spot':'Spots'} ausgewählt</strong><span>{selectedRows.filter(r => !filtered.some(f => f.id === r.id)).length} davon außerhalb des Filters</span><button className={styles.primary} disabled={busy} onClick={()=>openBulk()}>Angaben ändern</button><button disabled={busy} onClick={()=>openBulk(true)}>Bild setzen</button><button disabled={busy} onClick={() => { invalidate(); setSelected(new Set()); }}>Auswahl aufheben</button></section>}
  <p>{filtered.length} Spots im Filter. Nur auswertbare Profile können gemeinsam geändert werden.</p>
  <div className={styles.list}>{visibleRows.map(row => <article key={row.id} className={styles.row} style={{gridTemplateColumns:`minmax(200px,1.2fr) repeat(${Number(columns.value.includes('progress'))+Number(columns.value.includes('image')||columns.value.includes('missing'))},minmax(0,1fr))`}}><label className={styles.check}><input type="checkbox" aria-label={`${row.name} auswählen`} checked={selected.has(row.id)} disabled={busy || !row.available} onChange={() => toggle(row.id)}/><span><Link href={`/spots/${row.id}/edit`}>{row.name}</Link>{columns.value.includes('category')&&<small>{categoryLabel(row.category)} · {row.city ?? 'Stadt offen'}</small>}</span></label>{columns.value.includes('progress')&&<div><strong>{row.available ? `${row.profile?.completeness?.completed}/${row.profile?.completeness?.total} Angaben` : 'Nicht auswertbar'}</strong><small>{complete(row) ? 'Vollständig beantwortet' : row.profile?.label ?? 'Profil öffnen und prüfen'}</small><span className={styles.track}><i style={{ width: `${row.profile?.completeness?.percent ?? 0}%` }}/></span></div>}{(columns.value.includes('image')||columns.value.includes('missing'))&&<div>{columns.value.includes('image')&&<span>{imageLabel[row.image]}</span>}{columns.value.includes('missing')&&<small>{row.missing.slice(0, 3).map(m => m.label).join(' · ')}{row.missing.length > 3 ? ` · +${row.missing.length - 3} weitere` : ''}</small>}</div>}</article>)}</div>
  {filtered.length>25&&<nav className={styles.selection} aria-label="Profilseiten"><button disabled={page===0} onClick={()=>setPagination({key:filterKey,page:page-1})}>Zurück</button><span>Seite {page+1} von {Math.ceil(filtered.length/25)} · 25 pro Seite</span><button disabled={(page+1)*25>=filtered.length} onClick={()=>setPagination({key:filterKey,page:page+1})}>Weiter</button></nav>}
  {!filtered.length && !loading && <p>Keine Spots mit diesen Filtern. Passe deine Auswahl an.</p>}
  {editor && <section id="bulk-editor" className={styles.panel} aria-label="Massenänderung"><div className={styles.heading}><div><span>Gemeinsam bearbeiten</span><h2>Eine Änderung. {selected.size} ausgewählte Spots.</h2></div><button disabled={busy} onClick={() => setEditor(false)}>Schließen</button></div><p>Übernimm nur Angaben, die nachweislich für alle ausgewählten Spots stimmen. Angebote, Räume, Namen und Adressen bleiben individuell.</p>
   <fieldset disabled={busy} className={styles.controls}><label>Was möchtest du ändern?<select value={field} onChange={e => { setField(e.target.value); setDraft(null); invalidate(); }}><option value="IMAGE">Gemeinsames Platzhalterbild</option>{BULK_FIELDS.map(f => <option key={f.attributeKey} value={f.attributeKey}>{f.label}</option>)}</select></label><label>Vorhandene Angaben<select value={mode} onChange={e => { setMode(e.target.value as 'MISSING' | 'REPLACE'); invalidate(); }}><option value="MISSING">Nur Fehlendes ergänzen</option><option value="REPLACE">Vorhandene Angaben ausdrücklich ersetzen</option></select></label></fieldset>
   {field === 'IMAGE' ? <div className={styles.upload}><label>Platzhalter auswählen<input disabled={busy} type="file" accept="image/jpeg,image/png,image/webp" onChange={e => { const next = e.target.files?.[0] ?? null; setFile(next); setPreviewUrl(next ? URL.createObjectURL(next) : ''); invalidate(); }}/></label>{previewUrl && <Image src={previewUrl} alt="Vorschau des gemeinsamen Platzhalters" width={160} height={130} unoptimized/>}<p>Das Bild wird einmal hochgeladen und als Platzhalter verwendet. Bestehende Galerie-Fotos werden nicht gelöscht. Nur Bilder verwenden, für die du die nötigen Rechte hast.</p></div> : activeField && <div className={styles.input}><p>Angabe vorbereiten und mit „Übernehmen“ für die Vorschau vormerken. Noch kein Spot wird gespeichert.</p><FieldInput key={field} field={activeField} disabled={busy} onError={e => setError(e ?? '')} onDraftChange={onDraftChange} onSave={async (knowledgeState, value, validUntil) => { setDraft({ kind: 'FIELD', attributeKey: field, knowledgeState, value, validUntil: validUntil ?? null, mode }); invalidate(); setNotice('Angabe vorgemerkt. Jetzt Vorschau prüfen.'); }}/></div>}
   <button className={styles.primary} disabled={busy || !selected.size || (field === 'IMAGE' ? !file : !draft)} onClick={() => void buildPreview()}>{busy ? 'Bitte warten …' : 'Änderungen zuerst ansehen'}</button>
   {notice && <p role="status">{notice}</p>}
   {!!preview.length && <div className={styles.preview}><h3>Deine Vorschau</h3><p>{preview.filter(p => p.action === 'APPLY').length} werden geändert · {preview.filter(p => p.action === 'SKIP').length} bleiben unverändert. Die Vorschau gilt 30 Minuten.</p><ul>{preview.map(p => <li key={p.id}><strong>{p.name}</strong><span>{p.action === 'APPLY' ? `${p.before} → ${p.after}` : p.reason}</span><b>{results[p.id] ? resultLabels[results[p.id].status] : p.action === 'APPLY' ? 'Bereit' : 'Unverändert'}</b>{results[p.id]?.message && <small>{results[p.id].message}</small>}</li>)}</ul><p>Vorgang: {operation}</p><button className={styles.primary} disabled={busy || !preview.some(p => p.token && (!results[p.id] || results[p.id].status === 'ERROR'))} onClick={() => void apply()}>{busy ? 'Wird gespeichert …' : Object.keys(results).length ? 'Nicht bestätigte erneut versuchen' : `${preview.filter(p => p.action === 'APPLY').length} Änderungen jetzt speichern`}</button><p>Konflikte brauchen eine neue Vorschau. Zurückgehaltene Angaben bleiben im Prüfprozess und werden nicht als öffentlich bestätigt.</p></div>}
  </section>}
 </div>;
}

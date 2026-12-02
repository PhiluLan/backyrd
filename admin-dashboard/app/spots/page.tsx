"use client";

import { hasCurrentAdminMetrics } from "@/lib/currentAdminMetrics";
import { CurrentMetricsNotice } from "@/components/intelligence/CurrentMetricsNotice";
import Link from "next/link";
import { useAdminWorkspacePreferences } from "@/lib/adminWorkspacePreferences";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AdminPageHeader, EmptyState, ErrorState, FilterBar, LoadingState, StatusBadge } from "@/components/admin/AdminUi";
import { DateRangeSelector } from "@/components/intelligence/DateRangeSelector";
import { number, rangeFor, type Preset } from "@/lib/intelligence";
import { CategoryFilter } from "./CategoryFilter";
import { categoryFilter, categoryCounts, filterSpots, hasCategoryMetadata, loadAllSpotPages, spotListQuery, type CategoryFilter as CategoryFilterValue } from "@/lib/spotListFilters";
import { PRIMARY_CATEGORY_LABELS, type PrimaryCategory } from "@backyrd/world-knowledge-core/browser";
import { ProfileCompleteness } from "./ProfileCompleteness";
import { spotProfileStatus, type SpotProfileStatus } from "@/lib/spotProfileStatus";
import { supabase } from "@/lib/supabaseClient";

type Spot = { spot_id:string; name:string; city:string|null; status:string|null; partner:boolean; primary_category?:PrimaryCategory|null; views:number; users:number; decision_impressions:number; decision_opens:number; ctr:number; reviews:number; favorites:number; route_clicks:number; website_clicks:number; phone_clicks:number };
type Response = { categorySource?: "WORLD_AUTHORING_CURRENT_V1"; summary:{ spots:number; viewed:number; partner_spots:number; views:number }; spots:Spot[] };

const statusLabels: Record<string, string> = { approved: "Freigegeben", pending: "In Prüfung", archived: "Archiviert", rejected: "Abgelehnt" };
const LIST_COLUMNS = [['status','Status'],['profile','Profilstand'],['views','Aufrufe'],['decisions','Decision-Öffnungen'],['reviews','Reviews']] as const;
const DEFAULT_LIST_COLUMNS = ['status','profile'];
function parseListColumns(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && LIST_COLUMNS.some(([key])=>key===v)) : DEFAULT_LIST_COLUMNS;
}
const presetValues: Preset[] = ["today", "yesterday", "week", "last_week", "month", "last_month", "year", "last_year"];

export default function SpotsPage() {
  const columns = useAdminWorkspacePreferences("spot-catalogue-columns", DEFAULT_LIST_COLUMNS, parseListColumns);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const requestedPreset = params.get("zeitraum") as Preset | null;
  const [preset, setPreset] = useState<Preset>(requestedPreset && presetValues.includes(requestedPreset) ? requestedPreset : "month");
  const [data, setData] = useState<Response | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState(params.get("suche") ?? "");
  const [status, setStatus] = useState(params.get("status") ?? "all");
  const [category, setCategory] = useState<CategoryFilterValue>(() => categoryFilter(params.get("kategorie")));
  const [profiles, setProfiles] = useState<Record<string, {key:string; status:SpotProfileStatus}>>({});
  const [page, setPage] = useState(0);
  const [profileRevision, setProfileRevision] = useState(0);
  useEffect(() => {
    const refresh=()=>setProfileRevision(value=>value+1);
    const visible=()=>{if(document.visibilityState==="visible")refresh();};
    window.addEventListener("focus",refresh);
    window.addEventListener("backyrd:spot-profile-updated",refresh);
    document.addEventListener("visibilitychange",visible);
    return ()=>{window.removeEventListener("focus",refresh);window.removeEventListener("backyrd:spot-profile-updated",refresh);document.removeEventListener("visibilitychange",visible);};
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      const range = rangeFor(preset);
      try {
        const response = await loadAllSpotPages<Response>(async offset => {
          if (cancelled) throw new Error("Anfrage abgebrochen");
          const result = await supabase.rpc("admin_spots_intelligence_v1", { p_from:range.from, p_to:range.to, p_limit:2000, p_offset:offset, p_search:null });
          if (result.error) throw new Error(result.error.message);
          return result.data as Response;
        });
        if (!cancelled) { setError(""); setData(response); }
      } catch (cause) {
        if (!cancelled) { setError(cause instanceof Error ? cause.message : "Die Spotübersicht konnte nicht geladen werden. Bitte versuche es erneut."); setData(null); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [preset, profileRevision]);

  useEffect(() => {
    const query = spotListQuery({ search, status, category }, preset);
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll:false });
  }, [category, pathname, preset, router, search, status]);

  const categoriesAvailable = hasCategoryMetadata(data);
  const counts = useMemo(() => categoryCounts(data?.spots ?? [], { search, status }), [data, search, status]);
  const rows = useMemo(() => filterSpots(data?.spots ?? [], { search, status, category }), [category, data, search, status]);

  const pageSize=25;
  const totalPages=Math.max(1,Math.ceil(rows.length/pageSize));
  const activePage=Math.min(page,totalPages-1);
  const visibleRows=useMemo(()=>rows.slice(activePage*pageSize,(activePage+1)*pageSize),[rows,activePage]);
  const profileKey=`${visibleRows.map(spot=>spot.spot_id).join(",")}:${profileRevision}`;
  useEffect(() => {
    if (!columns.value.includes("profile")) return;
    let cancelled=false, cursor=0;
    // Only the visible page is read, with four requests in flight at most.
    const worker=async()=>{
      while(!cancelled && cursor<visibleRows.length){
        const spot=visibleRows[cursor++];
        let profile:SpotProfileStatus;
        try {
          const {data,error}=await supabase.rpc("world_product_authoring_detail_v1",{p_spot_id:spot.spot_id});
          if(error)throw error;
          profile=spotProfileStatus(data,spot.spot_id);
        } catch {profile={label:"Status nicht verfügbar",detail:"Profil öffnen und erneut prüfen",state:"unavailable"};}
        if(!cancelled)setProfiles(current=>({...current,[spot.spot_id]:{key:profileKey,status:profile}}));
      }
    };
    void Promise.all(Array.from({length:Math.min(4,visibleRows.length)},()=>worker()));
    return ()=>{cancelled=true;};
  },[visibleRows,profileKey,columns.value]);
  const profileCell = (spot: Spot) => {
    const entry = profiles[spot.spot_id];
    const profile = entry?.key === profileKey ? entry.status : undefined;
    return <ProfileCompleteness profile={profile} spotId={spot.spot_id} name={spot.name} />;
  };

  const categoryLabel = (spot: Spot) => categoriesAvailable
    ? spot.primary_category ? PRIMARY_CATEGORY_LABELS[spot.primary_category].de : "Ohne Hauptkategorie"
    : null;
  const detailsHref = (spot: Spot) => `/spots/${spot.spot_id}?from=${encodeURIComponent(rangeFor(preset).from)}&to=${encodeURIComponent(rangeFor(preset).to)}`;

  return (
    <div className="bi-page admin-page">
      <AdminPageHeader eyebrow="Spots · gemeinsame Wahrheit" title="Orte verwalten" description="Spots finden, Profile bearbeiten und veröffentlichte Angaben verwalten." actions={<><DateRangeSelector value={preset} onChange={setPreset}/><Link href="/spots/presentation" className="bi-actionButton">Detail-Darstellung</Link><Link href="/spots/import" className="bi-actionButton">Ortsimporte</Link><Link href="/spots/new" className="bi-primaryButton">Neuen Spot anlegen</Link></>} />
      {error ? <ErrorState message={error} /> : null}
      {params.get("archiviert") === "1" ? <div className="by-alert by-alertOk" role="status">Spot archiviert. Reviews und historische Daten bleiben erhalten.</div> : null}
      {loading ? <LoadingState label="Spots werden geladen …" /> : null}
      {data ? <>
        <section className="admin-summaryGrid" aria-label="Spot-Übersicht">
          <Summary label="Alle Spots" value={data.summary.spots} /><Summary label="Mit Aufrufen" value={data.summary.viewed} /><Summary label="Owner-Spots" value={data.summary.partner_spots} /><Summary label="Aufrufe" value={data.summary.views} />
        </section>
        <section className="admin-listPanel">
          <FilterBar resultLabel={category !== "all" && !categoriesAvailable ? loading ? "Hauptkategorien werden geladen …" : "Hauptkategorien nicht verfügbar" : `${rows.length} ${rows.length === 1 ? "Spot" : "Spots"}`}>
            <label className="admin-searchField"><span className="sr-only">Spot suchen</span><input value={search} onChange={(event) => {setSearch(event.target.value);setPage(0);}} placeholder="Spot oder Stadt suchen" /></label>
            <label><span className="sr-only">Status filtern</span><select value={status} onChange={(event) => {setStatus(event.target.value);setPage(0);}}><option value="all">Alle Status</option><option value="approved">Freigegeben</option><option value="pending">In Prüfung</option><option value="archived">Archiviert</option><option value="rejected">Abgelehnt</option></select></label>
            <CategoryFilter value={category} counts={counts} disabled={!categoriesAvailable || loading} onChange={value => { setCategory(value); setPage(0); }} />
            {(search || status !== "all" || category !== "all") ? <button type="button" className="admin-clearButton" onClick={() => { setSearch(""); setStatus("all"); setCategory("all"); setPage(0); }}>Filter löschen</button> : null}
          </FilterBar>
          <fieldset className="admin-listColumns"><legend>In der Liste anzeigen</legend>{LIST_COLUMNS.map(([key,label])=><label key={key}><input type="checkbox" checked={columns.value.includes(key)} disabled={!columns.ready} onChange={()=>columns.save(columns.value.includes(key)?columns.value.filter(c=>c!==key):[...columns.value,key])}/>{label}</label>)}<span>Für dich in diesem Browser gespeichert</span></fieldset>{columns.warning&&<p role="alert">{columns.warning}</p>}
          {!loading && !categoriesAvailable ? <p className="admin-categoryNotice" role="status">Die Hauptkategorien sind gerade nicht verfügbar. Bitte aktualisiere die Übersicht. Ohne Kategorie-Filter kannst du alle Spots weiterhin ansehen.</p> : null}
          {category !== "all" && !categoriesAvailable ? <EmptyState title="Hauptkategorien nicht verfügbar" description="Aktualisiere die Übersicht oder lösche den Kategorie-Filter. Die fehlenden Daten bedeuten nicht, dass es keine passenden Spots gibt." /> : rows.length === 0 ? <EmptyState title="Keine Spots gefunden" description="Passe Suche oder Filter an." /> : <>
            <CurrentMetricsNotice data={data}/><div className="admin-desktopTable"><table><thead><tr><th>Spot</th>{LIST_COLUMNS.filter(([key])=>columns.value.includes(key)).map(([key,label])=><th key={key}>{label}</th>)}<th>Aktionen</th></tr></thead><tbody>{visibleRows.map((spot) => { return <tr key={spot.spot_id}><td><strong>{spot.name}</strong><small>{spot.city || "Ort unbekannt"}{spot.partner ? " · Owner verwaltet" : ""}</small>{categoryLabel(spot) && <small>{categoryLabel(spot)}</small>}</td>{LIST_COLUMNS.filter(([key])=>columns.value.includes(key)).map(([key])=><td key={key}>{key==='status'?<StatusBadge tone={spot.status === "approved" ? "success" : spot.status === "pending" ? "warning" : spot.status === "rejected" ? "danger" : "neutral"}>{statusLabels[spot.status ?? ""] ?? "Unbekannt"}</StatusBadge>:key==='profile'?profileCell(spot):key==='reviews'?number(spot.reviews):hasCurrentAdminMetrics(data)?number(key==='views'?spot.views:spot.decision_opens):'—'}</td>)}<td><div className="admin-rowActions"><Link href={detailsHref(spot)}>Öffnen</Link><Link href={`/spots/${spot.spot_id}/edit`}>Pflegen</Link></div></td></tr>})}</tbody></table></div>
            <div className="admin-mobileList">{visibleRows.map((spot) => { return <article className="admin-spotCard" key={spot.spot_id}><div className="admin-cardTop"><div className="admin-spotThumb" aria-hidden="true">{spot.name.slice(0, 1).toUpperCase()}</div><div><h2>{spot.name}</h2><p>{spot.city || "Ort unbekannt"}{spot.partner ? " · Owner verwaltet" : ""}</p>{categoryLabel(spot) && <p>{categoryLabel(spot)}</p>}</div>{columns.value.includes('status')&&<StatusBadge tone={spot.status === "approved" ? "success" : spot.status === "pending" ? "warning" : "neutral"}>{statusLabels[spot.status ?? ""] ?? "Unbekannt"}</StatusBadge>}</div>{columns.value.includes('profile')&&profileCell(spot)}<dl>{LIST_COLUMNS.filter(([key])=>columns.value.includes(key)&&['views','decisions','reviews'].includes(key)).map(([key,label])=><div key={key}><dt>{label}</dt><dd>{key==='reviews'?number(spot.reviews):hasCurrentAdminMetrics(data)?number(key==='views'?spot.views:spot.decision_opens):'—'}</dd></div>)}</dl><div className="admin-cardActions"><Link href={detailsHref(spot)}>Öffnen</Link><Link href={`/spots/${spot.spot_id}/edit`}>Bearbeiten</Link><Link href={`/spots/${spot.spot_id}/enrichment`}>Prüfen</Link></div></article>})}</div>
            <div className="admin-profilePagination"><button type="button" onClick={()=>setProfileRevision(value=>value+1)}>Profilstand aktualisieren</button><span>Seite {activePage+1} von {totalPages}</span><button type="button" disabled={activePage===0} onClick={()=>setPage(activePage-1)}>Zurück</button><button type="button" disabled={activePage+1>=totalPages} onClick={()=>setPage(activePage+1)}>Weiter</button></div>
          </>}
        </section>
      </> : null}
    </div>
  );
}

function Summary({ label, value }: { label: string; value: number }) { return <article><span>{label}</span><strong>{number(value)}</strong></article>; }

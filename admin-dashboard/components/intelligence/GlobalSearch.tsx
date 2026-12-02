"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { rangeFor } from "@/lib/intelligence";
import { hasCurrentAdminMetrics } from "@/lib/currentAdminMetrics";

type Hit = { id: string; title: string; detail: string; href: string };
type Group = { label: string; hits: Hit[]; failed: boolean };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((v): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)) : [];
}
function label(value: unknown): string { return typeof value === "string" ? value : ""; }
function results(value: unknown, kind: "spots" | "users" | "owners"): Hit[] {
  if (!hasCurrentAdminMetrics(value)) throw Error("unavailable");
  const data = value as unknown as Record<string, unknown>;
  if (!Array.isArray(data[kind === "owners" ? "partners" : kind])) throw Error("unavailable");
  return records(data[kind === "owners" ? "partners" : kind]).slice(0, 8).flatMap(row => {
    const id = label(row[kind === "users" ? "user_id" : "spot_id"]);
    if (!uuid.test(id)) return [];
    if (kind === "users") return [{id, title: label(row.display_name) || label(row.username) || "Nutzer", detail: label(row.email) || label(row.city), href: `/users/${id}`}];
    return [{id, title: kind === "owners" ? label(row.owner_name) || "Owner" : label(row.name), detail: kind === "owners" ? label(row.name) : label(row.city), href: `/spots/${id}/${kind === "owners" ? "owner" : "edit"}`}];
  });
}

export function GlobalSearch() {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(false);
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const range = rangeFor("month"), base = {p_from:range.from,p_to:range.to,p_limit:8,p_search:query.trim()};
      const specs = [
        {label:"Spots",kind:"spots" as const,rpc:"admin_spots_intelligence_v1",params:{...base,p_offset:0}},
        {label:"Nutzer",kind:"users" as const,rpc:"admin_users_intelligence_v1",params:{...base,p_offset:0}},
        {label:"Owner & Spots",kind:"owners" as const,rpc:"admin_partners_intelligence_v1",params:base},
      ];
      void Promise.all(specs.map(async spec => {
        try {
          const response = await supabase.rpc(spec.rpc,spec.params).abortSignal(controller.signal);
          if (response.error) throw response.error;
          return {label:spec.label,hits:results(response.data,spec.kind),failed:false};
        } catch { return {label:spec.label,hits:[],failed:true}; }
      })).then(found => {if (!controller.signal.aborted) {setGroups(found);setLoading(false);}});
    }, 300);
    return () => { window.clearTimeout(timer);controller.abort(); };
  }, [query, open]);
  useEffect(() => {
    function close(event: PointerEvent) { if (event.target instanceof Node && !region.current?.contains(event.target)) {setOpen(false);setGroups([]);} }
    document.addEventListener("pointerdown",close);
    return () => document.removeEventListener("pointerdown",close);
  }, []);
  const close = () => {setOpen(false);setGroups([]);setQuery("");};
  return <div className="admin-globalSearch" ref={region} onKeyDown={event=>{if(event.key==="Escape"){close();region.current?.querySelector('input')?.focus();}}}>
    <label htmlFor="admin-global-search">Schnellsuche</label>
    <input id="admin-global-search" type="search" value={query} maxLength={120} autoComplete="off" placeholder="Spot, Nutzer oder Owner finden …" aria-controls="admin-search-results" onFocus={()=>{setOpen(true);if(query.trim().length>=2&&!groups.length)setLoading(true);}} onChange={event=>{setQuery(event.target.value);setOpen(true);setGroups([]);setLoading(event.target.value.trim().length>=2);}} />
    {open && <div id="admin-search-results" className="admin-searchResults"><div className="admin-searchHead"><span>Direkt zum Profil</span><button type="button" onClick={close}>Schließen</button></div>{query.trim().length<2 ? <p>Mindestens zwei Zeichen eingeben.</p> : loading ? <p role="status">Wird gesucht …</p> : <><p role="status">Bis zu 8 Treffer je Bereich.</p>{groups.map(group=><section key={group.label}><h2>{group.label}</h2>{group.failed?<p role="alert">Dieser Bereich konnte nicht durchsucht werden.</p>:!group.hits.length?<p>Keine Treffer.</p>:group.hits.map(hit=><Link key={hit.id} href={hit.href} onClick={close}><strong>{hit.title}</strong><small>{hit.detail}</small><span aria-hidden="true">→</span></Link>)}</section>)}</>}</div>}
  </div>;
}

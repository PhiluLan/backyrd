"use client";

import { ModerationBell } from "@/components/moderation/ModerationBell";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { feedbackInboxReady } from "@/lib/productFeedback";

type NavigationItem = { href: string; label: string; icon: string; paths: readonly string[]; children: readonly [string,string][] };
const navigationItems: NavigationItem[] = [
  {href:"/dashboard",label:"Übersicht",icon:"◫",paths:["/dashboard"],children:[]},
  {href:"/spots",label:"Spots",icon:"⌖",paths:["/spots","/world-knowledge","/spot-crawler","/spot-engine"],children:[["/spots","Alle Spots"],["/spots/profile-status","Profilstand & Massenänderungen"],["/world-knowledge","Wissen ergänzen"],["/spot-crawler","Neue Orte finden"],["/spots/import","Quellen & Import"],["/spot-engine","Recherchebetrieb"]]},
  {href:"/events",label:"Events",icon:"◷",paths:["/events"],children:[["/events","Alle Events"],["/events/new","Event anlegen"],["/events/seasonal","Saisonale Events"]]},
  {href:"/nuknuk",label:"Decision & NukNuk",icon:"✦",paths:["/nuknuk","/decision-diagnostics","/feedback"],children:[["/nuknuk","Anfragen & Status"],["/feedback","Produkt-Feedback"],["/decision-diagnostics","Anfrage testen"]]},
  {href:"/users",label:"Menschen & Owner",icon:"◎",paths:["/users","/user-intelligence","/claims","/partners"],children:[["/users","Nutzer"],["/claims","Owner-Anfragen"],["/partners","Owner & Spots"],["/user-intelligence","Geschmack & Lernsignale"],["/users/invite","Konto einladen"]]},
  {href:"/safety-integrity",label:"Moderation",icon:"!",paths:["/safety-integrity","/trust-moderation","/reviews","/moments"],children:[["/safety-integrity","Offene Aufgaben"],["/trust-moderation","Owner-Änderungen"],["/reviews","Reviews"],["/moments","Momente"],["/safety-integrity/overview","Bearbeitungsqualität"],["/safety-integrity/enforcement","Kontomaßnahmen"]]},
  {href:"/growth",label:"Analytics",icon:"↗",paths:["/growth"],children:[["/growth","Nutzung & Messabdeckung"],["/growth/pages","Seiten & Screens"],["/growth/seo","Website & SEO"]]},
  {href:"/system",label:"System & Einstellungen",icon:"⚙",paths:["/system","/founder","/errors","/founder/operations","/founder/engineering","/privacy","/moods","/taxonomy","/reference-locations","/spots/presentation","/decision"],children:[["/founder","Product-Betrieb"],["/system","App-Telemetrie"],["/errors","Fehler"],["/founder/operations","Betriebswerte"],["/founder/engineering","Entwicklung"],["/privacy","Datenschutz & Recht"],["/moods","Mood-Begriffe"],["/taxonomy","Kategorien"],["/reference-locations","Referenzorte & Nähe"],["/spots/presentation","Spot-Darstellung"],["/decision","Decision-Archiv"]]},
];
const exactSections = new Set(["/dashboard","/founder","/spots","/events","/users","/safety-integrity","/growth","/system"]);
function isActivePath(pathname:string,href:string):boolean { return pathname===href || (!exactSections.has(href)&&pathname.startsWith(`${href}/`)); }
function currentSection(pathname:string) {
  return [...navigationItems].reverse().find(item=>item.paths.some(path=>pathname===path||pathname.startsWith(`${path}/`)));
}
function NavigationLinks({pathname,onNavigate,feedbackReady}:{pathname:string;onNavigate?:()=>void;feedbackReady:boolean}) {
 const current=currentSection(pathname);
 return <>{navigationItems.map(item=><Fragment key={item.href}>
  <Link href={item.href} onClick={onNavigate} className={`bi-navItem ${current===item?"active":""}`} aria-current={pathname===item.href?"page":undefined}><span aria-hidden="true">{item.icon}</span>{item.label}</Link>
  {current===item&&item.children.length>0&&<div className="bi-contextNav" aria-label={`${item.label}: Unterseiten`}>{item.children.filter(([href])=>href!=="/feedback"||feedbackReady).map(([href,label])=><Link key={href} href={href} onClick={onNavigate} aria-current={isActivePath(pathname,href)?"page":undefined} className={isActivePath(pathname,href)?"selected":""}>{label}</Link>)}</div>}
 </Fragment>)}</>;
}

export function IntelligenceSidebar() {
  const pathname = usePathname() ?? "";
  const [mobileOpen, setMobileOpen] = useState(false);
  const [feedbackReady, setFeedbackReady] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    // A staged Git deployment must not advertise a feature before its DB release.
    // Future-only filtering checks the authenticated contract without reading feedback.
    void Promise.resolve(supabase.rpc("admin_list_product_feedback_v2", {
      p_from: "9999-01-01T00:00:00Z", p_limit: 1,
    }).abortSignal(controller.signal)).then(({ data, error }) => {
      if (!controller.signal.aborted) setFeedbackReady(!error && feedbackInboxReady(data));
    }).catch(() => {
      if (!controller.signal.aborted) setFeedbackReady(false);
    });
    return () => controller.abort();
  }, [pathname]);

  useEffect(() => {
    const closeAfterNavigation = window.setTimeout(() => setMobileOpen(false), 0);
    return () => window.clearTimeout(closeAfterNavigation);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) {
      document.body.classList.remove("bi-mobileMenuOpen");
      return;
    }

    document.body.classList.add("bi-mobileMenuOpen");

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    }

    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.classList.remove("bi-mobileMenuOpen");
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileOpen]);

  return (
    <>
      <aside className="bi-sidebar">
        <div className="bi-brand">
          <div className="bi-brandMark">B</div>
          <div>
            <strong>Backyrd</strong>
            <span>Intelligence</span>
          </div>
        </div>

        <nav className="bi-nav" aria-label="Admin-Navigation">
          <NavigationLinks pathname={pathname} feedbackReady={feedbackReady} />
        </nav>

        <div className="bi-sidebarFooter">
          <span className="bi-liveDot" />
          Geschützter Admin-Bereich
        </div>
      </aside>

      <header className="bi-mobileHeader">
        <Link href="/dashboard" className="bi-mobileBrand" aria-label="Backyrd Intelligence">
          <div className="bi-brandMark">B</div>
          <div>
            <strong>Backyrd</strong>
            <span>Intelligence</span>
          </div>
        </Link>

        <div className="admin-mobileActions"><ModerationBell /><button
          type="button"
          className="bi-mobileMenuButton"
          aria-label={mobileOpen ? "Menü schließen" : "Menü öffnen"}
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((current) => !current)}
        >
          <span />
          <span />
          <span />
        </button></div>
      </header>

      <nav className="bi-mobileQuickNav" aria-label="Schnellnavigation">
        <Link href="/dashboard" className={isActivePath(pathname, "/dashboard") ? "active" : ""}><span>◫</span>Übersicht</Link>
        <Link href="/spots" className={isActivePath(pathname, "/spots") ? "active" : ""}><span>⌖</span>Spots</Link>
        <Link href="/nuknuk" className={isActivePath(pathname, "/nuknuk") ? "active" : ""}><span>✦</span>Decision</Link>
        <Link href="/safety-integrity" className={isActivePath(pathname, "/safety-integrity") ? "active" : ""}><span>!</span>Moderation</Link>
      </nav>

      <button
        type="button"
        className={`bi-mobileBackdrop ${mobileOpen ? "open" : ""}`}
        aria-label="Menü schließen"
        tabIndex={mobileOpen ? 0 : -1}
        onClick={() => setMobileOpen(false)}
      />

      <aside
        className={`bi-mobileDrawer ${mobileOpen ? "open" : ""}`}
        aria-hidden={!mobileOpen}
      >
        <div className="bi-mobileDrawerHead">
          <div>
            <span>Backyrd Admin</span>
            <strong>Navigation</strong>
          </div>

          <button
            type="button"
            className="bi-mobileClose"
            aria-label="Menü schließen"
            onClick={() => setMobileOpen(false)}
          >
            ×
          </button>
        </div>

        <nav className="bi-nav bi-mobileNav" aria-label="Mobile Admin-Navigation">
          <NavigationLinks
            pathname={pathname}
            feedbackReady={feedbackReady}
            onNavigate={() => setMobileOpen(false)}
          />
        </nav>

        <div className="bi-mobileDrawerFooter">
          <span className="bi-liveDot" />
          Geschützter Admin-Bereich
        </div>
      </aside>
    </>
  );
}

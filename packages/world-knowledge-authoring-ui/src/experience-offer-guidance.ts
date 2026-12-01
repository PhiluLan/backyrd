import { OFFER_CATALOG, emptyExperienceConditions, type ExperienceProperty } from "@backyrd/world-knowledge-core/browser";

// Authoring choices project the existing storage contract. Legacy kinds remain readable.
export const offerLabel = (kind: string, fallback: string): string => kind === "FULL_MEAL" ? "Essen (ohne Trennung nach Mahlzeit)" : fallback;
export const selectableOffers = OFFER_CATALOG.filter(offer => offer.kind !== "GASTRONOMY");
export const clubOfferChoice = { kind: "EVENT", label: "Clubabend / Tanzen", choiceId: "CLUB_NIGHT" } as const;
export const clubActivity = (): ExperienceProperty => ({key:"experience.activity",label:null,state:"KNOWN",value:"Tanzen",conditions:emptyExperienceConditions()});
export const offerHelp = (kind: string): string => kind === "OTHER"
 ? "Für eine Leistung, die im Katalog fehlt. Vergib einen konkreten Namen und ergänze die angebotenen Tätigkeiten. Der Name allein wird nicht automatisch in Eigenschaften übersetzt."
 : kind === "MUSIC_EVENT" ? "Ein Musikereignis, zum Beispiel ein Konzert. Für Clubbetrieb mit Tanzfläche wähle stattdessen Clubabend / Tanzen."
 : kind === "FULL_MEAL" || kind === "GASTRONOMY" ? "Allgemeines Essensangebot, wenn du es nicht nach Frühstück, Mittagessen oder Abendessen trennst. Nicht zusätzlich für dieselben Mahlzeiten anlegen."
 : "Ergänze hier nur Angaben zu dieser Leistung. Gemeinsame Räume und deren Ausstattung werden einmal unter Räume & Bereiche gepflegt.";

/** Authoring navigation only: aliases never become stored offer facts. */
export function offerMatchesQuery(offer:{kind:string;label:string;activities?:readonly string[]},query:string):boolean {
 const aliases:Readonly<Record<string,readonly string[]>>={PRIVATE_CELEBRATION:["Geburtstag","Kindergeburtstag","Hochzeit","Fest","Party"],CAFE:["Kaffee"],OVERNIGHT_STAY:["Schlafen","Übernachten"],MOVEMENT_PLAY:["Spielen","Kleinkinder"],DRINKS:["Bier","Cocktails","Getränke"]};
 const text=[offer.label,...(offer.activities??[]),...(aliases[offer.kind]??[])].join(" ").normalize("NFD").replace(/\p{Diacritic}/gu,"").toLocaleLowerCase("de-CH");
 const needle=query.trim().normalize("NFD").replace(/\p{Diacritic}/gu,"").toLocaleLowerCase("de-CH");
 return needle.split(/\s+/).every(word=>text.includes(word));
}

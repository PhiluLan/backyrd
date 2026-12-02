import type { AuthoringField } from "@backyrd/world-knowledge-core/browser";

/** Presentation only: group the already category- and permission-filtered fields.
 * Unclassified fields remain editable in the final section, never discarded. */
export function commonFieldSections(fields: readonly AuthoringField[]) {
  const sections = [
    { id: "identity", title: "Über den Spot", description: "Name, Einordnung und das, was diesen Ort besonders macht.", matches: (key: string) => /^(identity\.|classification\.|purpose\.|description\.)/.test(key) },
    { id: "location", title: "Adresse & Standort", description: "Wo der Spot liegt und wie er auf der Karte gefunden wird.", matches: (key: string) => key.startsWith("location.") },
    { id: "contact", title: "Kontakt & Links", description: "So erreichen Gäste den Spot oder finden weitere Informationen.", matches: (key: string) => key.startsWith("contact.") },
    { id: "hours", title: "Öffnungszeiten & Betrieb", description: "Reguläre Zeiten, Sondertage und der aktuelle Betriebszustand.", matches: (key: string) => key.startsWith("hours.") || key === "state.current" },
    { id: "offering", title: "Angebot & Service", description: "Was der gesamte Spot anbietet und wie der Service funktioniert.", matches: (key: string) => key.startsWith("offering.") || ["operation.service_model", "operation.service_format", "operation.takeaway"].includes(key) },
    { id: "prices", title: "Preise & Bezahlung", description: "Allgemeine Preise und akzeptierte Bezahlarten. Angebotspreise bleiben beim jeweiligen Angebot.", matches: (key: string) => key.startsWith("operation.price_") || key === "operation.payment_methods" },
    { id: "atmosphere", title: "Atmosphäre & Besuch", description: "Wie sich der Ort anfühlt und für welche Situationen er passt.", matches: (key: string) => key.startsWith("context.") },
    { id: "facilities", title: "Platz & Ausstattung", description: "Gemeinsame Einrichtungen, Sitzplätze und Platz für Gruppen.", matches: (key: string) => /^(amenity\.|capacity\.)/.test(key) },
    { id: "access", title: "Zugänglichkeit", description: "Eingang, Wege und zugängliche Einrichtungen am Spot.", matches: (key: string) => key.startsWith("accessibility.") },
    { id: "rules", title: "Besuch & Regeln", description: "Reservation, Begleitung, Tiere und weitere Regeln für den Besuch.", matches: (key: string) => key.startsWith("rule.") || ["operation.laptop_policy", "operation.stay_policy"].includes(key) },
    { id: "additional", title: "Weitere Angaben", description: "Ergänzende Angaben und die optionale Ausfüllhilfe.", matches: () => true },
  ];
  const assigned = new Set<string>();
  return sections.flatMap(section => {
    const items = fields.filter(field => !assigned.has(field.attributeKey) && section.matches(field.attributeKey));
    items.forEach(field => assigned.add(field.attributeKey));
    return items.length ? [{ id: section.id, title: section.title, description: section.description, fields: items }] : [];
  });
}

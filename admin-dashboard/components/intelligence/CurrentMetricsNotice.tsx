import { hasCurrentAdminMetrics } from "@/lib/currentAdminMetrics";
export function CurrentMetricsNotice({ data, learning=false }: {data:unknown;learning?:boolean}) {
 if (!hasCurrentAdminMetrics(data)) return null;
 return <aside className="admin-dataNotice" aria-label="Datenquelle und Messabdeckung"><strong>{learning?"Aktuelle Lernsignale":"Aktuelle Datenquelle"}</strong><p>{learning?"Decision-Bezüge stammen aus aufbewahrten Product-Lernsignalen. Sie belegen weder sämtliche Suchen noch deren Ergebnisqualität.":"Decision-Zahlen zählen gemessene vNext-Abschlüsse und Öffnungen. Fehlende Einwilligung oder Telemetrie kann Nutzung ausblenden. Eine technische Antwort ist keine bestätigte Verständnisquote."}</p><small>Abgerufen {new Intl.DateTimeFormat("de-CH",{timeZone:"Europe/Zurich",dateStyle:"short",timeStyle:"short"}).format(new Date(data.generatedAt))}</small></aside>;
}

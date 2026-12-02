/** A source marker makes staged deployments fail honestly instead of displaying legacy metrics. */
export type CurrentAdminMetrics = { metricsVersion: "current-product@1.0"; generatedAt: string };
export function hasCurrentAdminMetrics(value: unknown): value is CurrentAdminMetrics {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && "metricsVersion" in value && value.metricsVersion === "current-product@1.0"
    && "generatedAt" in value && typeof value.generatedAt === "string" && Number.isFinite(Date.parse(value.generatedAt));
}
export const currentMetricsPending = "Die aktuelle Datenansicht ist noch nicht verfügbar. Historische Kennzahlen werden hier nicht als heutige Nutzung angezeigt.";

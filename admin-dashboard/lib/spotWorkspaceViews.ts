export type SpotViewFilters = {
  search: string; category: string; placeType: string; state: string; image: string;
  missing: string[]; match: string;
};
export type SpotWorkspaceView = { id: string; name: string; filters: SpotViewFilters };
export const EMPTY_VIEWS: SpotWorkspaceView[] = [];
export const DEFAULT_COLUMNS = ["category", "progress", "image", "missing"];
export const SPOT_COLUMNS = [
  ["category", "Kategorie & Stadt"], ["progress", "Profilstand"],
  ["image", "Titelbild"], ["missing", "Offene Angaben"],
] as const;
export function parseColumns(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && SPOT_COLUMNS.some(([key]) => key === v)) : DEFAULT_COLUMNS;
}
export function parseSpotViews(value: unknown): SpotWorkspaceView[] {
  if (!Array.isArray(value)) return EMPTY_VIEWS;
  return value.slice(0, 20).flatMap((raw: unknown) => {
    if (!raw || typeof raw !== "object") return [];
    const row = raw as Record<string, unknown>, f = row.filters;
    if (typeof row.id !== "string" || row.id.length > 80 || typeof row.name !== "string" || !row.name.trim() || row.name.length > 60 || !f || typeof f !== "object") return [];
    const filters = f as Record<string, unknown>;
    if (!["search", "category", "placeType", "state", "image", "match"].every(k => typeof filters[k] === "string" && (filters[k] as string).length <= 200) || !Array.isArray(filters.missing) || !filters.missing.every(v => typeof v === "string" && v.length <= 200)) return [];
    if (!["all", "complete", "missing", "unavailable"].includes(String(filters.state)) || !["all", "chosen", "placeholder", "missing", "unavailable"].includes(String(filters.image)) || !["any", "all"].includes(String(filters.match))) return [];
    return [{ id: row.id, name: row.name, filters: filters as SpotViewFilters }];
  });
}

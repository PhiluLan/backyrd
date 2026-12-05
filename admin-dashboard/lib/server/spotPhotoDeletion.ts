import {protectedMediaReference} from "../../../packages/shared/src/protected-media";

export function spotPhotoStoragePath(rawUrl: string, supabaseUrl: string): string | null {
  const reference=protectedMediaReference(rawUrl,supabaseUrl,"spot-photos");
  return reference?.bucket==="spot-photos"&&reference.path.length<=1024?reference.path:null;
}

export function photoDeleteErrorMessage(code: string): string {
  if (code.includes("photo_not_found")) return "Dieses Foto ist bereits gelöscht oder nicht mehr verfügbar.";
  if (code.includes("photo_storage_url_invalid")) return "Der Speicherort dieses Fotos ist ungültig und muss geprüft werden.";
  if (code.includes("multiple_references")) return "Dieses Bild wird noch an anderer Stelle verwendet und kann nicht sicher gelöscht werden.";
  if (code.includes("admin_required")) return "Dir fehlt die Berechtigung, dieses Foto zu löschen.";
  return "Das Foto konnte nicht vollständig gelöscht werden. Bitte versuche es erneut.";
}

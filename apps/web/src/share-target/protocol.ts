export const shareTargetPath = "/share-target";
export const shareFilesField = "files";
export const openSharedFiles = "barrels-open-shared-files";

const importIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const validShareId = (id: string | null): id is string => !!id && importIdPattern.test(id);

export const shareErrors = {
  session: "Autentifică-te în aplicație, apoi distribuie din nou fișierele.",
  format: "Distribuie fotografii sau documente PDF valide, de cel mult 10 MiB fiecare.",
  limit: "Distribuie cel mult 10 fișiere și 40 MiB într-un singur lot.",
  busy: "Ai deja importuri în așteptare. Termină sau anulează un import și încearcă din nou.",
  unavailable: "Importul nu mai este disponibil. Distribuie din nou fișierele.",
} as const;

export type ShareResult = { id: string } | { error: keyof typeof shareErrors };

export function shareResultRoute(result: ShareResult) {
  return shareTargetPath + ("id" in result ? "?import=" + result.id : "?error=" + result.error);
}

export function isShareResult(value: unknown): value is ShareResult {
  if (!value || typeof value !== "object") return false;
  return ("id" in value && typeof value.id === "string" && validShareId(value.id)) ||
    ("error" in value && typeof value.error === "string" && Object.hasOwn(shareErrors, value.error));
}

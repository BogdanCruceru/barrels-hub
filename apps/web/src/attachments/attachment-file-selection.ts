export const MAX_ATTACHMENT_BYTES = 10_485_760;
export const MAX_REQUEST_ATTACHMENTS = 10;

export interface FileValidationError {
  code: "EMPTY_FILE" | "FILE_TOO_LARGE" | "UNSUPPORTED_FILE";
  message: string;
}

const acceptedMimeTypes = new Set([
  "image/heic",
  "image/heif",
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const acceptedExtensions = new Set(["heic", "heif", "jpeg", "jpg", "png", "webp"]);
export function fileExtension(fileName: string): string | undefined {
  const match = /\.([^.]+)$/u.exec(fileName.trim().toLowerCase());
  return match?.[1];
}

export function isHeicOrHeif(file: File): boolean {
  const extension = fileExtension(file.name);
  const mimeType = file.type.trim().toLowerCase();
  return (
    extension === "heic" ||
    extension === "heif" ||
    mimeType === "image/heic" ||
    mimeType === "image/heif"
  );
}

export function declaredMimeTypeForFile(file: File): string {
  const mimeType = file.type.trim().toLowerCase();
  if (acceptedMimeTypes.has(mimeType)) return mimeType;
  const extension = fileExtension(file.name);
  if (extension === "heic") return "image/heic";
  if (extension === "heif") return "image/heif";
  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (extension === "png") return "image/png";
  if (extension === "webp") return "image/webp";
  return "application/octet-stream";
}

export function sameSelectedFile(left: File, right: File): boolean {
  return left.name === right.name && left.size === right.size &&
    left.lastModified === right.lastModified && left.type === right.type;
}

export function isPdfSelection(file: File): boolean {
  const mimeType = file.type.trim().toLowerCase();
  return mimeType === "application/pdf" ||
    ((mimeType === "" || mimeType === "application/octet-stream") && fileExtension(file.name) === "pdf");
}

export function validateSelectedFile(file: File, pdf = false): FileValidationError | undefined {
  if (pdf) {
    if (!file.size) return { code: "EMPTY_FILE", message: "Documentul selectat este gol." };
    if (file.size > MAX_ATTACHMENT_BYTES) {
      return { code: "FILE_TOO_LARGE", message: "Documentul depășește limita de 10 MiB." };
    }
    return isPdfSelection(file) ? undefined
      : { code: "UNSUPPORTED_FILE", message: "Selectează un document PDF." };
  }
  if (file.size === 0) return { code: "EMPTY_FILE", message: "Fotografia selectată este goală." };
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return { code: "FILE_TOO_LARGE", message: "Fotografia depășește limita de 10 MB." };
  }
  const mimeType = file.type.trim().toLowerCase();
  const extension = fileExtension(file.name);
  const extensionAccepted = extension ? acceptedExtensions.has(extension) : false;
  const mimeAccepted = acceptedMimeTypes.has(mimeType);
  const mimeCanBeUnknown = mimeType === "" || mimeType === "application/octet-stream";
  if (!mimeAccepted && !(mimeCanBeUnknown && extensionAccepted)) {
    return {
      code: "UNSUPPORTED_FILE",
      message: "Formatul aparent al fotografiei nu este acceptat.",
    };
  }
  return undefined;
}

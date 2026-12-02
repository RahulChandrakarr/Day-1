// Files a course can be made from. Browsers don't always know a file's type
// (.md often comes through blank), so it's worked out from the name too.

export const MAX_FILE_BYTES = 25 * 1024 * 1024;

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export const ACCEPT_FILES = Object.keys(TYPES)
  .map((ext) => `.${ext}`)
  .join(",");

export function fileType(file: { name: string; type: string }) {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (["doc", "xls", "ppt"].includes(ext))
    return { error: `Old .${ext} files can't be read. Save it as .${ext}x or PDF and upload that.` };
  const mime = TYPES[ext];
  if (!mime) return { error: "Upload a PDF, Word, Excel, PowerPoint, text file or a photo." };
  return { mime, ext };
}

export const fileIcon = (mime: string) =>
  mime === "application/pdf"
    ? "📄"
    : mime.startsWith("image/")
      ? "🖼️"
      : mime.includes("spreadsheet") || mime === "text/csv"
        ? "📊"
        : mime.includes("presentation")
          ? "📽️"
          : mime.includes("word") || mime.startsWith("text/")
            ? "📝"
            : "📎";

export const sizeText = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

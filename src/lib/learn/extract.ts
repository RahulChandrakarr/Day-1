import "server-only";
import { inflateRawSync } from "node:zlib";

// Turns an uploaded file into its text, one string per page. PDFs keep their
// pages; Word, Excel, PowerPoint and plain text are cut into slides, sheets
// or ~3000-character pieces at paragraph breaks. A photo or a scanned PDF
// gives no text: the caller then hands the file itself to the model.

const PAGE_CHARS = 3000;
// The most text kept from one file (a long book is ~1M characters)
const MAX_TOTAL = 1_500_000;

export const WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const EXCEL = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const POWERPOINT = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

// Files the model can look at directly when they have no text to read
export const modelReadable = (mime: string) =>
  mime === "application/pdf" || /^image\/(jpeg|png|webp)$/.test(mime);

export class UnreadableFile extends Error {}

export async function extractPages(bytes: Uint8Array, mime: string, name = ""): Promise<string[]> {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  let pages: string[];
  if (mime === "application/pdf" || ext === "pdf") pages = await pdfPages(bytes);
  else if (mime === WORD || ext === "docx") pages = chunk(docxText(unzip(bytes)));
  else if (mime === POWERPOINT || ext === "pptx") pages = pptxSlides(unzip(bytes));
  else if (mime === EXCEL || ext === "xlsx") pages = xlsxSheets(unzip(bytes)).flatMap((s) => chunk(s));
  else if (mime.startsWith("text/") || ["txt", "md", "csv"].includes(ext))
    pages = chunk(new TextDecoder().decode(bytes));
  else if (mime.startsWith("image/")) pages = [];
  else if (["doc", "xls", "ppt"].includes(ext) || mime.startsWith("application/vnd.ms-") || mime === "application/msword")
    throw new UnreadableFile(
      "This is an old Office file (.doc, .xls or .ppt). Save it as .docx, .xlsx or .pptx, or as a PDF, and upload that.",
    );
  else throw new UnreadableFile("This kind of file can't be read. Upload a PDF, Word, Excel, PowerPoint or text file.");

  const cleaned = pages.map((p) => p.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim());
  const total = cleaned.reduce((sum, p) => sum + p.length, 0);
  if (total === 0) return [];
  let used = 0;
  return cleaned.map((p) => {
    const kept = p.slice(0, Math.max(0, MAX_TOTAL - used));
    used += kept.length;
    return kept;
  });
}

async function pdfPages(bytes: Uint8Array) {
  const { extractText, getDocumentProxy } = await import("unpdf");
  try {
    // pdf.js takes ownership of the buffer it is given, so it gets a copy
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const { text } = await extractText(pdf, { mergePages: false });
    // A scan has little more than page numbers: treat it as having no text
    const total = text.reduce((sum, p) => sum + p.trim().length, 0);
    return total < 60 * text.length ? [] : text;
  } catch {
    throw new UnreadableFile("This PDF couldn't be opened. It may be damaged or password-protected.");
  }
}

// Long text cut into pieces at paragraph breaks
function chunk(text: string): string[] {
  const out: string[] = [];
  let current = "";
  for (const para of text.split(/\n+/)) {
    if (current && current.length + para.length > PAGE_CHARS) {
      out.push(current);
      current = "";
    }
    // A single paragraph longer than a page is split where it must be
    let rest = para;
    while (rest.length > PAGE_CHARS) {
      out.push(rest.slice(0, PAGE_CHARS));
      rest = rest.slice(PAGE_CHARS);
    }
    current = current ? `${current}\n${rest}` : rest;
  }
  if (current.trim()) out.push(current);
  return out;
}

// ---------------------------------------------------------------------------
// Office files are zip archives of XML
// ---------------------------------------------------------------------------
type Archive = Map<string, () => string>;

function unzip(bytes: Uint8Array): Archive {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // End of central directory: the last 22+ bytes, found by its signature
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new UnreadableFile("This file couldn't be opened. It may be damaged.");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files: Archive = new Map();
  const decoder = new TextDecoder();
  for (let n = 0; n < count && at + 46 <= bytes.length; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;
    files.set(name, () => {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const raw = bytes.subarray(start, start + size);
      if (method === 0) return decoder.decode(raw);
      if (method === 8) return decoder.decode(inflateRawSync(raw));
      return "";
    });
  }
  return files;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, code: string) => {
    if (code[0] === "#")
      return String.fromCodePoint(
        code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10),
      );
    return ENTITIES[code] ?? m;
  });

// The text of every <tag>…</tag> in a piece of XML, in order
const texts = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`, "g"))].map((m) => decode(m[1]));

function docxText(files: Archive) {
  const xml = files.get("word/document.xml")?.() ?? "";
  return xml
    .split(/<\/w:p>/)
    .map((para) => texts(para.replace(/<w:tab\/>/g, "<w:t>\t</w:t>"), "w:t").join(""))
    .filter((line) => line.trim())
    .join("\n");
}

const numbered = (files: Archive, pattern: RegExp) =>
  [...files.keys()]
    .map((name) => ({ name, n: Number(name.match(pattern)?.[1]) }))
    .filter((f) => f.n > 0)
    .sort((a, b) => a.n - b.n)
    .map((f) => files.get(f.name)!());

function pptxSlides(files: Archive) {
  return numbered(files, /^ppt\/slides\/slide(\d+)\.xml$/).map((xml) =>
    xml
      .split(/<\/a:p>/)
      .map((para) => texts(para, "a:t").join(""))
      .filter((line) => line.trim())
      .join("\n"),
  );
}

function xlsxSheets(files: Archive) {
  const shared = (files.get("xl/sharedStrings.xml")?.() ?? "")
    .split(/<\/si>/)
    .map((si) => texts(si, "t").join(""));
  const names = texts((files.get("xl/workbook.xml")?.() ?? "").replace(/<sheet [^>]*name="([^"]*)"[^>]*\/>/g, "<n>$1</n>"), "n");
  return numbered(files, /^xl\/worksheets\/sheet(\d+)\.xml$/).map((xml, i) => {
    const rows = xml.split(/<\/row>/).map((row) =>
      [...row.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)]
        .map(([, attrs, body = ""]) => {
          if (/t="s"/.test(attrs)) return shared[Number(texts(body, "v")[0])] ?? "";
          if (/t="inlineStr"/.test(attrs)) return texts(body, "t").join("");
          return texts(body, "v")[0] ?? "";
        })
        .filter((cell) => cell.trim())
        .join(" | ")
        .trim(),
    );
    return [`Sheet: ${names[i] ?? i + 1}`, ...rows.filter(Boolean)].join("\n");
  });
}

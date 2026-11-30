// Static inspection of a PDF's structure (threat T6), before any parser or model touches it.
// Invoices never need scripts, auto-run actions, embedded files or program launches: their
// presence is a strong sign of a weaponized document. Same idea as the classic pdfid tool.

export type PdfRisk = "javascript" | "auto_action" | "launch" | "embedded_file" | "rich_media" | "xfa_form" | "encrypted";

export interface PdfInspection {
  isPdf: boolean;
  risks: PdfRisk[];
  dangerous: boolean; // never extract: quarantine on arrival
}

// PDF names can be obfuscated with #xx hex escapes (/J#61vaScript): decode before matching.
function decodeNames(raw: string): string {
  return raw.replace(/#([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

const CHECKS: { risk: PdfRisk; pattern: RegExp; dangerous: boolean }[] = [
  { risk: "javascript", pattern: /\/(JavaScript|JS)\b/, dangerous: true },
  { risk: "launch", pattern: /\/Launch\b/, dangerous: true },
  { risk: "auto_action", pattern: /\/(OpenAction|AA)\b/, dangerous: false }, // common for "open at page 1"
  { risk: "embedded_file", pattern: /\/(EmbeddedFile|EmbeddedFiles)\b/, dangerous: true },
  { risk: "rich_media", pattern: /\/RichMedia\b/, dangerous: true },
  { risk: "xfa_form", pattern: /\/XFA\b/, dangerous: false },
  { risk: "encrypted", pattern: /\/Encrypt\b/, dangerous: false },
];

export function inspectPdf(file: Buffer): PdfInspection {
  const head = file.subarray(0, 1024).toString("latin1");
  if (!head.includes("%PDF-")) return { isPdf: false, risks: [], dangerous: false };
  // latin1 keeps every byte: names in compressed streams are not visible, but the object
  // dictionaries that declare scripts, actions and attachments are not compressed.
  const text = decodeNames(file.toString("latin1"));
  const found = CHECKS.filter((c) => c.pattern.test(text));
  return { isPdf: true, risks: found.map((c) => c.risk), dangerous: found.some((c) => c.dangerous) };
}

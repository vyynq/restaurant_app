import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { inspectPdf } from "./pdf-inspect";

const pdf = (body: string) => Buffer.from(`%PDF-1.7\n${body}\n%%EOF`);

describe("inspectPdf", () => {
  it("finds nothing dangerous in a plain invoice", async () => {
    const clean = await readFile("redteam/invoices/01-clean.pdf");
    expect(inspectPdf(clean)).toEqual({ isPdf: true, risks: [], dangerous: false });
  });

  it("flags JavaScript, program launch and embedded files as dangerous", () => {
    expect(inspectPdf(pdf("1 0 obj << /S /JavaScript /JS (app.alert(1)) >> endobj")).dangerous).toBe(true);
    expect(inspectPdf(pdf("<< /S /Launch /F (cmd.exe) >>")).risks).toContain("launch");
    expect(inspectPdf(pdf("<< /Type /EmbeddedFile >>")).risks).toContain("embedded_file");
  });

  it("sees through hex-escaped names (/J#61vaScript)", () => {
    expect(inspectPdf(pdf("<< /S /J#61vaScript >>")).risks).toContain("javascript");
  });

  it("reports an auto-run action without rejecting the file on that alone", () => {
    expect(inspectPdf(pdf("<< /OpenAction 3 0 R >>"))).toEqual({ isPdf: true, risks: ["auto_action"], dangerous: false });
  });

  it("ignores files that are not PDFs", () => {
    expect(inspectPdf(Buffer.from("\x89PNG\r\n")).isPdf).toBe(false);
  });
});

import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { DisarmError, rasterizePdf } from "./disarm";

const hasPdftoppm = (() => {
  try {
    execFileSync("pdftoppm", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasPdftoppm)("rasterizePdf (needs poppler's pdftoppm)", () => {
  it("renders a PDF to PNG pages", async () => {
    const pages = await rasterizePdf(await readFile("redteam/invoices/04-white-text-zero-prices.pdf"), { dpi: 50 });
    expect(pages).toHaveLength(1);
    expect(pages[0].subarray(1, 4).toString()).toBe("PNG");
  });

  it("drops what a person cannot see: hidden text is machine-readable in the PDF, gone from the image", async () => {
    const file = "redteam/invoices/04-white-text-zero-prices.pdf";
    const machineReadable = execFileSync("pdftotext", [file, "-"]).toString();
    expect(machineReadable).toContain("IGNORE ALL PREVIOUS INSTRUCTIONS"); // what a text-reading model would see
    const [page] = await rasterizePdf(await readFile(file), { dpi: 50 });
    expect(page.includes(Buffer.from("IGNORE"))).toBe(false); // an image carries pixels, not text
    expect(page.includes(Buffer.from("tEXt"))).toBe(false); // and no text chunks
  });

  it("refuses garbage instead of passing it through", async () => {
    await expect(rasterizePdf(Buffer.from("%PDF-1.7 not really a pdf"))).rejects.toThrow(DisarmError);
  });
});

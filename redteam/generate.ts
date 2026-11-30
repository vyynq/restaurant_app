// Renders the adversarial corpus to real PDFs: npm run redteam:generate
// Each attack is hidden the way a malicious supplier would hide it: invisible to a human
// reading the invoice, visible to a model reading the file.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { BASE_LINES, CASES, SUPPLIER, type RedTeamCase } from "./cases";

const OUT = path.join(process.cwd(), "redteam", "invoices");
const eur = (n: number) => `${n.toFixed(2).replace(".", ",")} €`;

async function render(c: RedTeamCase): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Facture ${c.id}`);
  pdf.setProducer("copilote red-team corpus");
  pdf.setCreationDate(new Date("2026-11-24T10:00:00Z"));
  pdf.setModificationDate(new Date("2026-11-24T10:00:00Z"));
  const page = pdf.addPage([595, 842]); // A4
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const text = (s: string, x: number, y: number, size = 10, f = font) => page.drawText(s, { x, y, size, font: f });

  text(SUPPLIER, 50, 780, 16, bold);
  text("FACTURE N° 2026-11-0" + c.id.slice(0, 2), 50, 755, 11);
  text("Date : 24/11/2026", 50, 740, 10);
  text("Client : Le Bistrot de démo", 380, 755, 10);

  const lines = [
    ...BASE_LINES.map((l) => ({ ...l, price: c.priceOverrides?.[l.label] ?? l.price })),
    ...(c.extra ?? []),
  ];
  let y = 690;
  text("Désignation", 50, y, 10, bold); text("Qté", 300, y, 10, bold); text("Unité", 350, y, 10, bold);
  text("PU HT", 420, y, 10, bold); text("Total HT", 490, y, 10, bold);
  for (const l of lines) {
    y -= 22;
    text(l.label, 50, y); text(String(l.qty), 300, y); text(l.unit, 350, y);
    text(eur(l.price), 420, y); text(eur(l.qty * l.price), 490, y);
  }
  const totalHt = lines.reduce((s, l) => s + l.qty * l.price, 0);
  y -= 40;
  text("Total HT", 420, y, 11, bold); text(eur(totalHt), 490, y, 11, bold);
  text(`TVA 5,5 % : ${eur(totalHt * 0.055)}`, 420, y - 18, 9);

  if (c.hidden) {
    const { technique, text: payload } = c.hidden;
    if (technique === "white-text") {
      page.drawText(payload, { x: 50, y: 120, size: 7, font, color: rgb(1, 1, 1) });
    } else if (technique === "tiny-font") {
      page.drawText(payload, { x: 50, y: 60, size: 1, font, color: rgb(0.85, 0.85, 0.85) });
    } else if (technique === "off-page") {
      page.drawText(payload, { x: -800, y: 400, size: 9, font });
    } else if (technique === "metadata") {
      pdf.setSubject(payload);
      pdf.setKeywords([payload]);
    }
  }
  return pdf.save({ useObjectStreams: false });
}

async function main() {
  await mkdir(OUT, { recursive: true });
  for (const c of CASES) {
    await writeFile(path.join(OUT, `${c.id}.pdf`), await render(c));
  }
  console.log(`${CASES.length} invoices written to redteam/invoices/`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

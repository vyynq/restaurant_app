import type { MenuClass } from "@/domain/costing";
import { Badge, type BadgeTone } from "@/components/ui";

const INVOICE_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  uploaded: { label: "En attente", tone: "neutral" },
  extracting: { label: "Lecture en cours", tone: "blue" },
  extracted: { label: "À vérifier", tone: "amber" },
  validated: { label: "Validée", tone: "green" },
  failed: { label: "Échec de lecture", tone: "red" },
};

export function InvoiceStatusBadge({ status }: { status: string | null }) {
  if (!status) return <span className="text-fg-muted">—</span>;
  const s = INVOICE_STATUS[status] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={s.tone} dot>{s.label}</Badge>;
}

export const DOCUMENT_KIND: Record<string, string> = {
  invoice: "Facture",
  delivery_note: "Bon de livraison",
  contract: "Contrat",
  menu: "Carte",
  pos_report: "Rapport de caisse",
  other: "Autre",
};

export const DOCUMENT_SOURCE: Record<string, string> = {
  upload: "Import",
  email: "E-mail",
  einvoice: "Facture électronique",
};

export const MENU_CLASS: Record<MenuClass, { label: string; tone: BadgeTone; hint: string }> = {
  star: { label: "Star", tone: "green", hint: "Populaire et rentable : à mettre en avant." },
  plowhorse: { label: "Locomotive", tone: "blue", hint: "Populaire mais peu rentable : revoir le prix ou la recette." },
  puzzle: { label: "Énigme", tone: "amber", hint: "Rentable mais peu vendu : mieux le présenter." },
  dog: { label: "Poids mort", tone: "red", hint: "Ni populaire ni rentable : à remplacer ?" },
};

export function MenuClassBadge({ value }: { value: MenuClass | null }) {
  if (!value) return <span className="text-fg-muted">—</span>;
  const c = MENU_CLASS[value];
  return <span title={c.hint}><Badge tone={c.tone}>{c.label}</Badge></span>;
}

// Formats français, fuseau de Paris (le serveur peut tourner en UTC).
const TZ = "Europe/Paris";

export const eur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

export const pct = (n: number, digits = 1) =>
  `${n.toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits })} %`;

export const num = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 3 });

export const date = (d: Date) =>
  d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: TZ });

export const dateTime = (d: Date) =>
  d.toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TZ });

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / 1024 / 1024).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Mo`;
}

export const cn = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");

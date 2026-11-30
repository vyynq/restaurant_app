// Honeytokens (threat T10): decoys no legitimate user ever touches. Any contact is an attacker
// exploring the app, so it raises a critical event immediately, with no threshold.
//
//   - decoy accounts: plausible admin emails that do not exist (HONEYTOKEN_EMAILS overrides);
//   - a decoy document id, advertised in robots.txt like a forgotten private page;
//   - decoy paths that scanners probe (/admin, /.env, /wp-login.php…).

const DEFAULT_EMAILS = ["admin@copilote.local", "support@copilote.local", "backup@copilote.local"];

export const DECOY_DOCUMENT_ID = process.env.HONEYTOKEN_DOCUMENT_ID ?? "7c1e2a90-4f3b-4d6e-9a8b-0d5c6e7f8a91";

export const DECOY_PATHS = [
  "/admin", "/administrator", "/wp-login.php", "/wp-admin", "/.env", "/.git/config",
  "/phpmyadmin", "/backup.zip", "/server-status",
];

export function isDecoyEmail(email: unknown): boolean {
  if (typeof email !== "string") return false;
  const list = process.env.HONEYTOKEN_EMAILS?.split(",").map((s) => s.trim().toLowerCase()) ?? DEFAULT_EMAILS;
  return list.includes(email.trim().toLowerCase());
}

export function isDecoyPath(pathname: string): boolean {
  const p = pathname.toLowerCase().replace(/\/+$/, "") || "/";
  return DECOY_PATHS.some((d) => p === d || p.startsWith(`${d}/`));
}

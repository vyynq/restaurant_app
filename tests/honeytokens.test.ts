import { describe, expect, it } from "vitest";
import { isDecoyEmail, isDecoyPath } from "@/server/security/honeytokens";
import { clientIp } from "@/server/security/events";

describe("honeytokens", () => {
  it("recognizes decoy accounts whatever the case or spacing", () => {
    expect(isDecoyEmail("admin@copilote.local")).toBe(true);
    expect(isDecoyEmail("  Admin@Copilote.LOCAL ")).toBe(true);
    expect(isDecoyEmail("demo@copilote.local")).toBe(false);
    expect(isDecoyEmail(undefined)).toBe(false);
  });

  it("recognizes decoy paths and their sub-paths, not look-alikes", () => {
    for (const p of ["/admin", "/admin/", "/ADMIN/users", "/.env", "/.git/config", "/wp-login.php"]) expect(isDecoyPath(p)).toBe(true);
    for (const p of ["/", "/documents", "/administration-guide", "/menu", "/.envelope"]) expect(isDecoyPath(p)).toBe(false);
  });

  it("takes the first X-Forwarded-For hop as the client address", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "198.51.100.7, 10.0.0.1" }))).toBe("198.51.100.7");
    expect(clientIp(new Headers({ "x-real-ip": "198.51.100.8" }))).toBe("198.51.100.8");
    expect(clientIp(new Headers())).toBeNull();
  });
});

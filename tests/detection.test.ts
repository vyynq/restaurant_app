// Detection rules against a real, migrated PostgreSQL. Skipped without a database.
// Events are written the way the app writes them (app_user, append-only); rules run with the
// detector connection. Every test uses its own actor/address so tests never see each other's events.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { Pool } from "pg";

const enabled = !!process.env.APP_DATABASE_URL && !!(process.env.DETECTOR_DATABASE_URL || process.env.DATABASE_URL);

describe.skipIf(!enabled)("detection rules", async () => {
  const { pool: appPool } = await import("@/server/db/client");
  const { logSecurityEvent } = await import("@/server/security/events");
  const { runDetection, RULES, detectorConnectionString } = await import("@/server/security/detection");
  const detector = new Pool({ connectionString: detectorConnectionString(), max: 1 });
  afterAll(() => detector.end());

  const ip = () => `203.0.113.${1 + (randomBytes(1)[0] % 254)}-${randomBytes(3).toString("hex")}`;
  const only = (id: string) => RULES.filter((r) => r.id === id);

  it("the application role can append events but neither read nor erase them", async () => {
    await logSecurityEvent({ type: "test.append_only", severity: "info" });
    await expect(appPool.query("select * from security_events limit 1")).rejects.toThrow(/permission denied/);
    await expect(appPool.query("delete from security_events")).rejects.toThrow(/permission denied/);
    await expect(appPool.query("update security_events set severity = 'info'")).rejects.toThrow(/permission denied/);
    await expect(appPool.query("delete from security_alerts")).rejects.toThrow(/permission denied/);
  });

  it("R1: nine failures is a typo streak, ten is a brute force; alerts are not repeated", async () => {
    const actor = `victim-${randomUUID()}@test.local`;
    for (let i = 0; i < 9; i++) await logSecurityEvent({ type: "auth.sign_in.failure", severity: "low", actor, ip: ip() });
    expect(await runDetection(detector, only("R1-brute-force"))).toEqual([]);

    await logSecurityEvent({ type: "auth.sign_in.failure", severity: "low", actor, ip: ip() });
    const [alert, ...rest] = (await runDetection(detector, only("R1-brute-force"))).filter((a) => a.evidence.actor === actor);
    expect(rest).toEqual([]);
    expect(alert).toMatchObject({ rule: "R1-brute-force", severity: "high", evidence: { failures: 10 } });

    // Next run, same burst: deduplicated.
    expect((await runDetection(detector, only("R1-brute-force"))).filter((a) => a.evidence.actor === actor)).toEqual([]);
  });

  it("R2: many accounts from one address, but not one account failing repeatedly", async () => {
    const one = ip();
    for (let i = 0; i < 6; i++) await logSecurityEvent({ type: "auth.sign_in.failure", severity: "low", actor: "same@test.local", ip: one });
    expect((await runDetection(detector, only("R2-credential-stuffing"))).filter((a) => a.evidence.ip === one)).toEqual([]);

    const two = ip();
    for (let i = 0; i < 5; i++) await logSecurityEvent({ type: "auth.sign_in.failure", severity: "low", actor: `u${i}@test.local`, ip: two });
    expect((await runDetection(detector, only("R2-credential-stuffing"))).filter((a) => a.evidence.ip === two)).toHaveLength(1);
  });

  it("R3: a single honeytoken contact is enough", async () => {
    const actor = `intruder-${randomUUID()}`;
    await logSecurityEvent({ type: "honeytoken.triggered", severity: "critical", actor, details: { token: "decoy_document" } });
    const alerts = (await runDetection(detector, only("R3-honeytoken"))).filter((a) => a.evidence.actor === actor);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].severity).toBe("critical");
  });

  it("successful activity never raises an alert", async () => {
    const actor = `normal-${randomUUID()}@test.local`;
    const addr = ip();
    for (let i = 0; i < 30; i++) {
      await logSecurityEvent({ type: "auth.sign_in.success", severity: "info", actor, ip: addr });
    }
    const alerts = await runDetection(detector);
    expect(alerts.filter((a) => JSON.stringify(a.evidence).includes(actor) || JSON.stringify(a.evidence).includes(addr))).toEqual([]);
  });
});

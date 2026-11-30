// Security event log (threat T10). Every event goes to two places:
//   - stdout as one JSON line ({"security_event": ...}), for a log pipeline (Loki, Wazuh…);
//   - the append-only security_events table, read by the detection rules.
// Logging must never break the request it describes: failures are reported, not thrown.
import { sql } from "drizzle-orm";
import { db } from "@/server/db/client";

export type Severity = "info" | "low" | "medium" | "high" | "critical";

export interface SecurityEvent {
  type: string;
  severity: Severity;
  restaurantId?: string | null;
  actor?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  details?: Record<string, unknown>;
}

/**
 * Client IP. Behind the production reverse proxy, the proxy overwrites X-Forwarded-For; without
 * it, the header is attacker-controlled (see threat T2): never use this value for authorization.
 */
export function clientIp(headers: Headers | null | undefined): string | null {
  if (!headers) return null;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip") || null;
}

export async function logSecurityEvent(e: SecurityEvent): Promise<void> {
  const event = { ...e, details: e.details ?? {}, at: new Date().toISOString() };
  console.log(JSON.stringify({ security_event: event }));
  try {
    await db.execute(sql`
      insert into security_events (type, severity, restaurant_id, actor, ip, user_agent, details)
      values (${e.type}, ${e.severity}, ${e.restaurantId ?? null}, ${e.actor?.slice(0, 320) ?? null},
              ${e.ip?.slice(0, 64) ?? null}, ${e.userAgent?.slice(0, 300) ?? null}, ${JSON.stringify(event.details)}::jsonb)`);
  } catch (err) {
    console.error("[security] could not record event", e.type, err instanceof Error ? err.message : err);
  }
}

/** Shortcut when a Request is at hand. */
export function eventFromRequest(request: Request | Headers | null | undefined) {
  const headers = request instanceof Request ? request.headers : request;
  return { ip: clientIp(headers), userAgent: headers?.get("user-agent") ?? null };
}

import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { eventFromRequest, logSecurityEvent, type Severity } from "@/server/security/events";

// Runtime detection (threat T10): Falco watches every container's system calls and
// Falcosidekick forwards its alerts here, so runtime alerts (a shell in the sandbox, an
// unexpected binary) land in the same append-only log and detection rules as app events.

const FalcoAlert = z.object({
  rule: z.string().max(200),
  priority: z.string().max(20),
  output: z.string().max(2000).optional(),
  time: z.string().max(40).optional(),
  output_fields: z.record(z.string(), z.unknown()).optional(),
  tags: z.array(z.string().max(60)).max(30).optional(),
});

const SEVERITY: Record<string, Severity> = {
  emergency: "critical", alert: "critical", critical: "critical",
  error: "high", warning: "high", notice: "medium",
};

function authorized(header: string | null, token: string): boolean {
  const given = Buffer.from(header?.replace(/^Bearer /, "") ?? "");
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(request: Request) {
  const token = process.env.RUNTIME_ALERT_TOKEN;
  if (!token) return Response.json({ error: "runtime alerts are not configured" }, { status: 503 });
  if (!authorized(request.headers.get("authorization"), token)) {
    await logSecurityEvent({ type: "runtime.webhook_unauthorized", severity: "medium", ...eventFromRequest(request) });
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const parsed = FalcoAlert.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid alert" }, { status: 400 });

  const a = parsed.data;
  const f = a.output_fields ?? {};
  const field = (k: string) => (typeof f[k] === "string" ? (f[k] as string).slice(0, 300) : undefined);
  await logSecurityEvent({
    type: "runtime.falco",
    severity: SEVERITY[a.priority.toLowerCase()] ?? "low",
    actor: field("k8s.pod.name") ?? null,
    details: {
      rule: a.rule,
      priority: a.priority,
      namespace: field("k8s.ns.name"),
      pod: field("k8s.pod.name"),
      container: field("container.name"),
      cmdline: field("proc.cmdline"),
      tags: a.tags,
    },
  });
  return Response.json({ ok: true });
}

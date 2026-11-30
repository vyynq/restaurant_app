import { eventFromRequest, logSecurityEvent } from "@/server/security/events";

// Decoy paths (/admin, /.env, /wp-login.php…) are rewritten here by src/proxy.ts.
// Internet scanners hit these constantly, so one hit is only "medium"; rule R5 raises an alert
// when the same address walks through several of them.
async function trap(request: Request): Promise<Response> {
  const path = request.headers.get("x-honeypot-path") ?? new URL(request.url).pathname;
  await logSecurityEvent({
    type: "honeytoken.path_probe",
    severity: "medium",
    ...eventFromRequest(request),
    details: { path: path.slice(0, 200), method: request.method },
  });
  return new Response("Not Found", { status: 404, headers: { "Content-Type": "text/plain" } });
}

export const GET = trap;
export const POST = trap;
export const PUT = trap;
export const DELETE = trap;

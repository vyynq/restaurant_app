import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/server/auth";
import { eventFromRequest, logSecurityEvent } from "@/server/security/events";

const handler = toNextJsHandler(auth);

// The rate limiter answers before any Better Auth hook runs: record throttling here.
async function withThrottleLog(request: Request, run: (r: Request) => Promise<Response>) {
  const response = await run(request);
  if (response.status === 429) {
    await logSecurityEvent({
      type: "auth.rate_limited",
      severity: "medium",
      ...eventFromRequest(request),
      details: { path: new URL(request.url).pathname },
    });
  }
  return response;
}

export const GET = (request: Request) => withThrottleLog(request, handler.GET);
export const POST = (request: Request) => withThrottleLog(request, handler.POST);

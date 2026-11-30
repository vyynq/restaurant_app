// Better Auth plugin: records every sign-in / sign-up outcome as a security event.
// Hooks run for HTTP calls to /api/auth/* AND for server actions (auth.api.signInEmail),
// so an attacker cannot avoid the log by skipping the sign-in form.
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";
import { clientIp, logSecurityEvent } from "./events";
import { isDecoyEmail } from "./honeytokens";

const SIGN_IN = "/sign-in/email";
const SIGN_UP = "/sign-up/email";

type HookCtx = { path?: string; body?: unknown; headers?: Headers; context: { returned?: unknown } };

function emailOf(ctx: HookCtx): string | null {
  const email = (ctx.body as { email?: unknown } | undefined)?.email;
  return typeof email === "string" ? email.trim().toLowerCase().slice(0, 320) : null;
}

function origin(ctx: HookCtx) {
  return { ip: clientIp(ctx.headers), userAgent: ctx.headers?.get("user-agent") ?? null };
}

export function securityEventsPlugin(): BetterAuthPlugin {
  return {
    id: "security-events",
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === SIGN_UP || ctx.path === SIGN_IN,
          handler: createAuthMiddleware(async (ctx) => {
            const email = emailOf(ctx);
            if (!isDecoyEmail(email)) return;
            // Nobody legitimate knows these addresses: they only appear in places an attacker
            // would harvest (leaked lists, page source). Alert, and never let the account exist.
            await logSecurityEvent({
              type: "honeytoken.triggered",
              severity: "critical",
              actor: email,
              ...origin(ctx),
              details: { token: "decoy_account", path: ctx.path },
            });
            throw new APIError("UNAUTHORIZED", { message: "Invalid email or password" });
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) => ctx.path === SIGN_IN || ctx.path === SIGN_UP,
          handler: createAuthMiddleware(async (ctx) => {
            const returned = ctx.context.returned;
            const failed = isAPIError(returned) || returned instanceof Error;
            const signIn = ctx.path === SIGN_IN;
            const status = isAPIError(returned) ? returned.statusCode : undefined;
            await logSecurityEvent({
              type: `auth.${signIn ? "sign_in" : "sign_up"}.${failed ? "failure" : "success"}`,
              severity: failed ? (signIn ? "low" : "info") : "info",
              actor: emailOf(ctx),
              ...origin(ctx),
              details: failed ? { status } : {},
            });
          }),
        },
      ],
    },
  };
}

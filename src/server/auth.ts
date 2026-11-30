import "server-only";
import { nextCookies } from "better-auth/next-js";
import { createAuth } from "@/server/auth-config";

// Instance used by the app: nextCookies lets Server Actions set the session cookie.
// This plugin must stay last.
export const auth = createAuth([nextCookies()]);

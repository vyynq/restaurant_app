import "server-only";
import { nextCookies } from "better-auth/next-js";
import { createAuth } from "@/server/auth-config";

// Instance utilisée par l'application : nextCookies permet aux Server Actions de poser
// le cookie de session. Ce plugin doit rester le dernier.
export const auth = createAuth([nextCookies()]);

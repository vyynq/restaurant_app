import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { pool } from "@/server/db/client";
import { securityEventsPlugin } from "@/server/security/auth-events";

// Authentication (Better Auth), on the same PostgreSQL through app_user.
// The auth_* tables are created by migrations/0003_auth.sql (versioned SQL is the source of truth);
// column names are mapped to snake_case like the rest of the schema.
const ts = { createdAt: "created_at", updatedAt: "updated_at" };

/**
 * Builds the auth instance. No Next.js dependency: usable from scripts (seed) and tests.
 * The app goes through src/server/auth.ts.
 */
export function createAuth(plugins: BetterAuthPlugin[] = []) {
  return betterAuth({
    appName: "Copilote",
    database: pool,
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL,

    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      autoSignIn: true,
      // Switches to true once email sending is wired (phase 2).
      requireEmailVerification: false,
    },

    user: {
      modelName: "auth_user",
      fields: { emailVerified: "email_verified", ...ts },
    },
    session: {
      modelName: "auth_session",
      fields: { expiresAt: "expires_at", ipAddress: "ip_address", userAgent: "user_agent", userId: "user_id", ...ts },
      expiresIn: 60 * 60 * 24 * 30, // 30 days
      updateAge: 60 * 60 * 24, // extended at most once a day
      // Signed copy of the session in a cookie: most requests skip the database lookup.
      // Trade-off: a session revoked from another device stays usable for up to 5 minutes
      // (signing out on this device clears the cookie immediately).
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    account: {
      modelName: "auth_account",
      fields: {
        accountId: "account_id",
        providerId: "provider_id",
        userId: "user_id",
        accessToken: "access_token",
        refreshToken: "refresh_token",
        idToken: "id_token",
        accessTokenExpiresAt: "access_token_expires_at",
        refreshTokenExpiresAt: "refresh_token_expires_at",
        ...ts,
      },
    },
    verification: {
      modelName: "auth_verification",
      fields: { expiresAt: "expires_at", ...ts },
    },

    // Rate limiting on sensitive routes (sign-in, sign-up).
    rateLimit: {
      enabled: true,
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 3 },
      },
    },

    advanced: {
      database: { generateId: "uuid" },
      // Secure cookies follow the app URL, not NODE_ENV: `npm start` on http://localhost
      // would otherwise set Secure cookies that Safari rejects over plain HTTP.
      useSecureCookies: (process.env.BETTER_AUTH_URL ?? "").startsWith("https://"),
    },
    telemetry: { enabled: false },
    plugins: [securityEventsPlugin(), ...plugins],
  });
}

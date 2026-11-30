import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { pool } from "@/server/db/client";

// Authentification (Better Auth), branchée sur le même PostgreSQL via app_user.
// Les tables auth_* sont créées par migrations/0003_auth.sql (le SQL versionné fait foi) ;
// les noms de colonnes sont mappés en snake_case comme le reste du schéma.
const ts = { createdAt: "created_at", updatedAt: "updated_at" };

/**
 * Construit l'instance d'authentification. Sans dépendance à Next.js : utilisable par
 * les scripts (seed) et les tests. L'application passe par src/server/auth.ts.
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
      // Passera à true quand l'envoi d'e-mails sera branché (phase 2).
      requireEmailVerification: false,
    },

    user: {
      modelName: "auth_user",
      fields: { emailVerified: "email_verified", ...ts },
    },
    session: {
      modelName: "auth_session",
      fields: { expiresAt: "expires_at", ipAddress: "ip_address", userAgent: "user_agent", userId: "user_id", ...ts },
      expiresIn: 60 * 60 * 24 * 30, // 30 jours
      updateAge: 60 * 60 * 24, // prolongée au plus une fois par jour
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

    // Limitation de débit sur les routes sensibles (connexion, inscription).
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
      useSecureCookies: process.env.NODE_ENV === "production",
    },
    telemetry: { enabled: false },
    plugins,
  });
}

// Environment check, run once at server start (src/instrumentation.ts).
// Fails fast with one clear message instead of an error on every request.

const REQUIRED = ["APP_DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "MASTER_KEY"] as const;

// The dev master key published in .env.example: never acceptable in production.
export const EXAMPLE_MASTER_KEY = "KTP+7SW1ZaSEUHvLQxjtKb7W/7k56hCa3c6pjw0jJ4w=";

export function checkEnv(env: Record<string, string | undefined> = process.env): string[] {
  const problems: string[] = REQUIRED.filter((k) => !env[k]).map((k) => `${k} is missing`);

  const secret = env.BETTER_AUTH_SECRET;
  if (secret && secret.length < 32) problems.push("BETTER_AUTH_SECRET must be at least 32 characters");
  if (secret && env.NODE_ENV === "production" && secret.startsWith("change-me")) {
    problems.push("BETTER_AUTH_SECRET still has the placeholder value from .env.example");
  }

  const masterKey = env.MASTER_KEY;
  if (masterKey && Buffer.from(masterKey, "base64").length !== 32) {
    problems.push("MASTER_KEY must be 32 bytes, base64-encoded (openssl rand -base64 32)");
  }
  if (masterKey && env.NODE_ENV === "production" && masterKey === EXAMPLE_MASTER_KEY) {
    problems.push("MASTER_KEY still has the public value from .env.example");
  }

  const url = env.BETTER_AUTH_URL;
  if (url && !/^https?:\/\/[^/]+/.test(url)) problems.push("BETTER_AUTH_URL must look like http://localhost:3000");

  return problems;
}

/** Prints every configuration problem and stops the process. Node.js runtime only. */
export function assertEnvOrExit(): void {
  const problems = checkEnv();
  if (problems.length === 0) return;
  const list = problems.map((p) => `  - ${p}`).join("\n");
  console.error(`\nInvalid configuration (.env):\n${list}\nSee .env.example. Generate secrets with: openssl rand -base64 32\n`);
  process.exit(1);
}

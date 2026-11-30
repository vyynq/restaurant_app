// Runs once when the Next.js server starts: fail fast on a broken .env.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { assertEnvOrExit } = await import("@/server/env");
    assertEnvOrExit();
    const { startTelemetry } = await import("@/server/telemetry");
    startTelemetry("app");
  }
}

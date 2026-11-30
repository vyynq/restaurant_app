import { describe, expect, it } from "vitest";
import { checkEnv } from "./env";

const ok = {
  APP_DATABASE_URL: "postgres://app_user:x@localhost:5432/copilote",
  BETTER_AUTH_SECRET: "a".repeat(44),
  BETTER_AUTH_URL: "http://localhost:3000",
  MASTER_KEY: Buffer.alloc(32, 7).toString("base64"),
};

describe("checkEnv", () => {
  it("accepts a complete configuration", () => {
    expect(checkEnv(ok)).toEqual([]);
  });

  it("lists every missing variable", () => {
    expect(checkEnv({})).toEqual([
      "APP_DATABASE_URL is missing", "BETTER_AUTH_SECRET is missing", "BETTER_AUTH_URL is missing", "MASTER_KEY is missing",
    ]);
  });

  it("rejects a short secret and the placeholder in production", () => {
    expect(checkEnv({ ...ok, BETTER_AUTH_SECRET: "short" })).toContain("BETTER_AUTH_SECRET must be at least 32 characters");
    expect(checkEnv({ ...ok, NODE_ENV: "production", BETTER_AUTH_SECRET: "change-me-dev-secret-at-least-32-characters" }))
      .toContain("BETTER_AUTH_SECRET still has the placeholder value from .env.example");
  });

  it("rejects a malformed master key and the public example key in production", async () => {
    const { EXAMPLE_MASTER_KEY } = await import("./env");
    expect(checkEnv({ ...ok, MASTER_KEY: "dG9vLXNob3J0" })).toContain("MASTER_KEY must be 32 bytes, base64-encoded (openssl rand -base64 32)");
    expect(checkEnv({ ...ok, NODE_ENV: "production", MASTER_KEY: EXAMPLE_MASTER_KEY }))
      .toContain("MASTER_KEY still has the public value from .env.example");
  });
});

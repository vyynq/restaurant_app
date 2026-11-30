import { describe, expect, it } from "vitest";
import { checkEnv } from "./env";

const ok = {
  APP_DATABASE_URL: "postgres://app_user:x@localhost:5432/copilote",
  BETTER_AUTH_SECRET: "a".repeat(44),
  BETTER_AUTH_URL: "http://localhost:3000",
};

describe("checkEnv", () => {
  it("accepts a complete configuration", () => {
    expect(checkEnv(ok)).toEqual([]);
  });

  it("lists every missing variable", () => {
    expect(checkEnv({})).toEqual([
      "APP_DATABASE_URL is missing", "BETTER_AUTH_SECRET is missing", "BETTER_AUTH_URL is missing",
    ]);
  });

  it("rejects a short secret and the placeholder in production", () => {
    expect(checkEnv({ ...ok, BETTER_AUTH_SECRET: "short" })).toContain("BETTER_AUTH_SECRET must be at least 32 characters");
    expect(checkEnv({ ...ok, NODE_ENV: "production", BETTER_AUTH_SECRET: "change-me-dev-secret-at-least-32-characters" }))
      .toContain("BETTER_AUTH_SECRET still has the placeholder value from .env.example");
  });
});

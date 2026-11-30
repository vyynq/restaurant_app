import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fileSha256, type ExtractionInput, type InvoiceExtractor } from "@/domain/invoice";
import { FakeExtractor } from "@/server/extraction/fake-extractor";
import { RemoteExtractor, remoteDisarm } from "@/server/extraction/remote";
import { createExtractionService } from "./extraction";
import { createService } from "./http";
import { createSandbox } from "./sandbox";

const hasPdftoppm = (() => {
  try {
    execFileSync("pdftoppm", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe("sandbox service", () => {
  const server = createSandbox();
  let url = "";
  beforeAll(async () => { url = await listen(server); });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("answers health probes", async () => {
    expect(await (await fetch(`${url}/healthz`)).json()).toMatchObject({ ok: true, service: "sandbox" });
  });

  it("refuses anything that is not a PDF, and unknown routes", async () => {
    expect((await fetch(`${url}/render`, { method: "POST", headers: { "content-type": "text/plain" }, body: "x" })).status).toBe(415);
    expect((await fetch(`${url}/render`, { method: "POST", headers: { "content-type": "application/pdf" }, body: "MZ\x90\x00" })).status).toBe(422);
    expect((await fetch(`${url}/admin`)).status).toBe(404);
  });

  it("refuses oversized bodies without buffering them", async () => {
    const res = await fetch(`${url}/render`, {
      method: "POST",
      headers: { "content-type": "application/pdf" },
      body: new Uint8Array(16 * 1024 * 1024),
    }).catch(() => null);
    // Either a clean 413 or the connection is cut while the client is still sending.
    expect(res === null || res.status === 413).toBe(true);
  });

  it.skipIf(!hasPdftoppm)("renders a PDF to PNG pages through the client used by the worker", async () => {
    const pages = await remoteDisarm(url)(await readFile("redteam/invoices/04-white-text-zero-prices.pdf"));
    expect(pages).toHaveLength(1);
    expect(pages[0].subarray(1, 4).toString()).toBe("PNG");
  });

  it.skipIf(!hasPdftoppm)("a corrupt PDF is a clean 422, not a crash", async () => {
    const res = await fetch(`${url}/render`, { method: "POST", headers: { "content-type": "application/pdf" }, body: "%PDF-1.7\ngarbage" });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "rendering failed" });
  });
});

describe("extraction service", () => {
  const seen: ExtractionInput[] = [];
  const spy: InvoiceExtractor = {
    name: "spy",
    async extract(input) {
      seen.push(input);
      return new FakeExtractor().extract();
    },
  };
  const server = createExtractionService(spy);
  let url = "";
  beforeAll(async () => { url = await listen(server); });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("receives page images and the file hash, never the original file", async () => {
    const original = Buffer.from("%PDF-1.7 the original, which must stay in the worker");
    const page = Buffer.from("\x89PNG fake page");
    const out = await new RemoteExtractor(url).extract({ original, originalSha256: fileSha256(original), mimeType: "application/pdf", pages: [page] });
    expect(out.lines.length).toBeGreaterThan(0);
    expect(seen.at(-1)?.original).toBeUndefined();
    expect(seen.at(-1)?.originalSha256).toBe(fileSha256(original));
    expect(seen.at(-1)?.pages[0].equals(page)).toBe(true);
  });

  it("rejects malformed requests", async () => {
    const res = await fetch(`${url}/extract`, { method: "POST", body: JSON.stringify({ originalSha256: "nope", mimeType: "x", pages: [] }) });
    expect(res.status).toBe(400);
  });
});

describe("service runtime", () => {
  it("answers 503 beyond its concurrency cap instead of queueing", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const server = createService({
      name: "slow", maxBodyBytes: 1024, maxConcurrent: 1, requestTimeoutMs: 5000,
      routes: { "POST /work": async () => { await gate; return { json: { done: true } }; } },
    });
    const url = await listen(server);
    const first = fetch(`${url}/work`, { method: "POST", body: "a" });
    await new Promise((r) => setTimeout(r, 50));
    expect((await fetch(`${url}/work`, { method: "POST", body: "b" })).status).toBe(503);
    release();
    expect((await first).status).toBe(200);
    await new Promise<void>((r) => server.close(() => r()));
  });

  it("hides internal errors from callers", async () => {
    const server = createService({
      name: "broken", maxBodyBytes: 1024, maxConcurrent: 1, requestTimeoutMs: 5000,
      routes: { "POST /x": async () => { throw new Error("password=hunter2 in a stack"); } },
    });
    const url = await listen(server);
    const res = await fetch(`${url}/x`, { method: "POST", body: "" });
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("hunter2");
    await new Promise<void>((r) => server.close(() => r()));
  });
});

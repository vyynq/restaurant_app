// Content disarm and reconstruction (threats T6 and T7).
//
// Before a model sees a PDF, each page is rendered to a PNG image. Only what a person would
// see survives: white text, text outside the page, metadata, scripts and attachments vanish.
// The rendering runs in a constrained child process: no environment variables, a private
// temporary directory, a page limit, a wall-clock timeout and, when available, a memory limit.
// In production this process runs in a separate container without network access.
import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { remoteDisarm } from "./remote";

export interface DisarmOptions {
  maxPages?: number;
  dpi?: number;
  timeoutMs?: number;
  memoryLimitBytes?: number;
  rasterizer?: string; // poppler's pdftoppm
}

const DEFAULTS: Required<DisarmOptions> = {
  maxPages: 5,
  dpi: 150,
  timeoutMs: 20_000,
  memoryLimitBytes: 512 * 1024 * 1024,
  rasterizer: process.env.PDF_RASTERIZER ?? "pdftoppm",
};

export class DisarmError extends Error {}

const SAFE_PATH = "/usr/local/bin:/usr/bin:/bin";

function run(cmd: string, args: string[], timeoutMs: number, cwd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // Only a fixed PATH is passed down: no secrets from our environment reach the renderer.
    execFile(cmd, args, { cwd, timeout: timeoutMs, killSignal: "SIGKILL", env: { PATH: SAFE_PATH } as unknown as NodeJS.ProcessEnv, maxBuffer: 1024 * 1024 }, (err: Error | null) =>
      err ? reject(new DisarmError(`${path.basename(cmd)} failed: ${err.message.split("\n")[0]}`)) : resolve());
  });
}

async function hasPrlimit(): Promise<boolean> {
  try {
    await run("prlimit", ["--version"], 2_000, tmpdir());
    return true;
  } catch {
    return false;
  }
}

/** Renders the first pages of a PDF to PNG images. */
export async function rasterizePdf(pdf: Buffer, options: DisarmOptions = {}): Promise<Buffer[]> {
  const o = { ...DEFAULTS, ...options };
  const dir = await mkdtemp(path.join(tmpdir(), "disarm-"));
  try {
    await writeFile(path.join(dir, "in.pdf"), pdf, { mode: 0o600 });
    const args = ["-png", "-r", String(o.dpi), "-f", "1", "-l", String(o.maxPages), "in.pdf", "page"];
    if (await hasPrlimit()) {
      await run("prlimit", [`--as=${o.memoryLimitBytes}`, "--", o.rasterizer, ...args], o.timeoutMs, dir);
    } else {
      await run(o.rasterizer, args, o.timeoutMs, dir);
    }
    const pages = (await readdir(dir)).filter((f) => f.startsWith("page") && f.endsWith(".png")).sort();
    if (pages.length === 0) throw new DisarmError("No page could be rendered");
    return Promise.all(pages.map((p) => readFile(path.join(dir, p))));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function rasterizerAvailable(bin: string): Promise<boolean> {
  try {
    await run(bin, ["-v"], 5_000, tmpdir());
    return true;
  } catch {
    return false;
  }
}

/**
 * SANDBOX_URL set: render in the sandbox service. Otherwise in-process:
 * DISARM=on (production: refuse to start without a rasterizer), off, or auto (default: on when
 * pdftoppm is installed, e.g. in the worker image; skipped with a warning on a laptop without it).
 */
export async function disarmFromEnv(): Promise<((pdf: Buffer) => Promise<Buffer[]>) | null> {
  // Split deployment: rendering happens in the sandbox service, never in the worker.
  if (process.env.SANDBOX_URL) return remoteDisarm(process.env.SANDBOX_URL);
  const mode = process.env.DISARM ?? "auto";
  if (mode === "off") return null;
  const available = await rasterizerAvailable(DEFAULTS.rasterizer);
  if (!available && mode === "on") throw new Error(`DISARM=on but ${DEFAULTS.rasterizer} is not installed`);
  if (!available) {
    console.warn(`[disarm] ${DEFAULTS.rasterizer} not found: PDFs are not rasterized before extraction (DISARM=auto)`);
    return null;
  }
  return (pdf) => rasterizePdf(pdf);
}

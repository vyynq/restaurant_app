// Minimal ClamAV client (threat T6): streams a buffer to clamd with the INSTREAM command.
// Protocol: "zINSTREAM\0", then chunks of <4-byte big-endian length><data>, then a zero-length
// chunk; clamd answers "stream: OK" or "stream: <signature> FOUND".
// Enabled with CLAMAV_HOST (and CLAMAV_PORT, default 3310); otherwise no scan is performed.
import net from "node:net";

export interface ScanResult {
  clean: boolean;
  signature?: string;
}

export type Scanner = (data: Buffer) => Promise<ScanResult>;

const CHUNK = 64 * 1024;

export function clamavScanner(host: string, port = 3310, timeoutMs = 30_000): Scanner {
  return (data) =>
    new Promise((resolve, reject) => {
      const socket = net.createConnection({ host, port });
      let answer = "";
      socket.setTimeout(timeoutMs, () => socket.destroy(new Error("clamd timeout")));
      socket.on("error", reject);
      socket.on("data", (d) => (answer += d.toString("utf8")));
      socket.on("end", () => {
        const reply = answer.replace(/\0/g, "").trim();
        if (/: OK$/.test(reply)) return resolve({ clean: true });
        const found = reply.match(/: (.+) FOUND$/);
        if (found) return resolve({ clean: false, signature: found[1] });
        reject(new Error(`Unexpected clamd reply: ${reply.slice(0, 200)}`));
      });
      socket.on("connect", () => {
        socket.write("zINSTREAM\0");
        for (let i = 0; i < data.length; i += CHUNK) {
          const chunk = data.subarray(i, i + CHUNK);
          const size = Buffer.alloc(4);
          size.writeUInt32BE(chunk.length);
          socket.write(size);
          socket.write(chunk);
        }
        socket.end(Buffer.alloc(4)); // zero-length chunk: end of stream
      });
    });
}

/** Scanner from the environment, or null when no antivirus is configured. */
export function scannerFromEnv(): Scanner | null {
  const host = process.env.CLAMAV_HOST;
  return host ? clamavScanner(host, Number(process.env.CLAMAV_PORT ?? 3310)) : null;
}

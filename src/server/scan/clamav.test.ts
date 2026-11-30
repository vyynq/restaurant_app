import net from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clamavScanner } from "./clamav";

// The industry-standard antivirus test string (harmless; every antivirus flags it).
// Assembled at runtime so this source file itself is not flagged by antivirus software.
const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + "EICAR-STANDARD-ANTIVIRUS-" + "TEST-FILE!$H+H*";

/** A fake clamd that speaks INSTREAM and flags the EICAR string, like the real daemon. */
let server: net.Server;
let port: number;
beforeAll(async () => {
  server = net.createServer((socket) => {
    let buf = Buffer.alloc(0);
    socket.on("data", (d) => (buf = Buffer.concat([buf, d])));
    socket.on("end", () => {
      const header = "zINSTREAM\0";
      expect(buf.subarray(0, header.length).toString()).toBe(header);
      let i = header.length;
      const parts: Buffer[] = [];
      for (;;) {
        const n = buf.readUInt32BE(i);
        i += 4;
        if (n === 0) break;
        parts.push(buf.subarray(i, i + n));
        i += n;
      }
      const content = Buffer.concat(parts).toString("latin1");
      socket.end(content.includes("EICAR-STANDARD") ? "stream: Eicar-Test-Signature FOUND\0" : "stream: OK\0");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as net.AddressInfo).port;
});
afterAll(() => server.close());

describe("clamavScanner", () => {
  it("reports a clean file", async () => {
    expect(await clamavScanner("127.0.0.1", port)(Buffer.from("%PDF-1.7 facture"))).toEqual({ clean: true });
  });

  it("reports the signature of an infected file, even across several chunks", async () => {
    const big = Buffer.concat([Buffer.alloc(200_000, 0x20), Buffer.from(EICAR)]);
    expect(await clamavScanner("127.0.0.1", port)(big)).toEqual({ clean: false, signature: "Eicar-Test-Signature" });
  });

  it("fails loudly when the daemon is unreachable", async () => {
    await expect(clamavScanner("127.0.0.1", 1, 1000)(Buffer.from("x"))).rejects.toThrow();
  });
});

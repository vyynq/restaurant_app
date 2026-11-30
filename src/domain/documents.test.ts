import { describe, expect, it } from "vitest";
import { checkDocument, inboxTokenFromAddress } from "./documents";

describe("checkDocument", () => {
  it("accepts PDFs, photos and XML invoices", () => {
    expect(checkDocument("application/pdf", 120_000)).toBeNull();
    expect(checkDocument("image/jpeg", 2_000_000, { fromEmail: true })).toBeNull();
    expect(checkDocument("application/xml; charset=utf-8", 8_000)).toBeNull();
  });

  it("refuses unknown types, empty or oversized files", () => {
    expect(checkDocument("application/x-msdownload", 1000)).toBe("unsupported_type");
    expect(checkDocument("application/pdf", 0)).toBe("empty");
    expect(checkDocument("application/pdf", 25 * 1024 * 1024)).toBe("too_large");
  });

  it("drops small email signature logos, not invoice photos", () => {
    expect(checkDocument("image/png", 6_000, { fromEmail: true })).toBe("signature_image");
    expect(checkDocument("image/png", 6_000)).toBeNull();
  });
});

describe("inboxTokenFromAddress", () => {
  const token = "0123456789abcdef0123456789abcdef";

  it("reads the token from both address forms", () => {
    expect(inboxTokenFromAddress(`${token}@factures.example.fr`, "factures.example.fr")).toBe(token);
    expect(inboxTokenFromAddress(`Bistrot <${token.toUpperCase()}@Factures.example.fr>`, "factures.example.fr"))
      .toBe(token);
  });

  it("refuses another domain or a malformed token", () => {
    expect(inboxTokenFromAddress(`${token}@autre.fr`, "factures.example.fr")).toBeNull();
    expect(inboxTokenFromAddress("contact@factures.example.fr", "factures.example.fr")).toBeNull();
  });
});

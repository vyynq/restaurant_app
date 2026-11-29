import { describe, expect, it } from "vitest";
import { checkDocument, inboxTokenFromAddress } from "./documents";

describe("checkDocument", () => {
  it("accepte PDF, photos et factures XML", () => {
    expect(checkDocument("application/pdf", 120_000)).toBeNull();
    expect(checkDocument("image/jpeg", 2_000_000, { fromEmail: true })).toBeNull();
    expect(checkDocument("application/xml; charset=utf-8", 8_000)).toBeNull();
  });

  it("refuse les types inconnus, les fichiers vides ou trop gros", () => {
    expect(checkDocument("application/x-msdownload", 1000)).toBe("unsupported_type");
    expect(checkDocument("application/pdf", 0)).toBe("empty");
    expect(checkDocument("application/pdf", 25 * 1024 * 1024)).toBe("too_large");
  });

  it("écarte les petits logos de signature d'e-mail, pas les photos de factures", () => {
    expect(checkDocument("image/png", 6_000, { fromEmail: true })).toBe("signature_image");
    expect(checkDocument("image/png", 6_000)).toBeNull();
  });
});

describe("inboxTokenFromAddress", () => {
  const token = "0123456789abcdef0123456789abcdef";

  it("lit le jeton dans les deux formes d'adresse", () => {
    expect(inboxTokenFromAddress(`${token}@factures.example.fr`, "factures.example.fr")).toBe(token);
    expect(inboxTokenFromAddress(`Bistrot <${token.toUpperCase()}@Factures.example.fr>`, "factures.example.fr"))
      .toBe(token);
  });

  it("refuse un autre domaine ou un jeton mal formé", () => {
    expect(inboxTokenFromAddress(`${token}@autre.fr`, "factures.example.fr")).toBeNull();
    expect(inboxTokenFromAddress("contact@factures.example.fr", "factures.example.fr")).toBeNull();
  });
});

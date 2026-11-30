import type { MetadataRoute } from "next";
import { DECOY_DOCUMENT_ID } from "@/server/security/honeytokens";

// The disallowed document is a decoy: crawlers that respect robots.txt never fetch it, so
// anyone who opens it read this file looking for hidden pages (see src/server/security/access.ts).
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/sign-in", disallow: ["/", `/documents/${DECOY_DOCUMENT_ID}`] },
  };
}

import { getCurrentContext } from "@/server/current-restaurant";
import { recordDocumentMiss } from "@/server/security/access";
import { getDocument } from "@/server/queries";
import { storeFromEnv } from "@/server/storage";
import { readDocumentContent } from "@/server/documents/content";

const PREVIEWABLE = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

/** Returns the original file, as received. RLS guarantees one only reads one's own documents.
 * Response texts are user-facing (opened in the browser), hence in French. */
export async function GET(request: Request, ctx: RouteContext<"/api/documents/[id]/file">) {
  const current = await getCurrentContext();
  if (!current) return new Response("Non autorisé", { status: 401 });
  const { restaurantId } = current;

  const { id } = await ctx.params;
  const data = await getDocument(restaurantId, id);
  if (!data) {
    await recordDocumentMiss(id, { restaurantId, userId: current.user.id, headers: request.headers }, "file");
    return new Response("Introuvable", { status: 404 });
  }
  const { doc } = data;

  let body: Buffer;
  try {
    body = await readDocumentContent(restaurantId, doc, storeFromEnv());
  } catch (err) {
    console.error(`[documents] cannot read the stored object of ${doc.id}`, err);
    return new Response("Fichier introuvable dans le stockage", { status: 404 });
  }
  const inline = new URL(request.url).searchParams.has("inline") && PREVIEWABLE.has(doc.mimeType);
  const name = encodeURIComponent(doc.filename);

  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": PREVIEWABLE.has(doc.mimeType) ? doc.mimeType : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
      "X-Content-Type-Options": "nosniff",
      // A document received from a third party never runs scripts in our origin.
      "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
      "Cache-Control": "private, max-age=3600",
    },
  });
}

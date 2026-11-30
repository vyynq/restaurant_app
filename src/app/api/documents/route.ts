import { ingestDocument } from "@/server/documents/ingest";
import { getCurrentRestaurantId } from "@/server/current-restaurant";
import { enqueueExtraction } from "@/server/queue";
import { storeFromEnv } from "@/server/storage";
import { scannerFromEnv } from "@/server/scan/clamav";

const MAX_FILES = 20;

/** Document upload from the app (drag and drop or file picker).
 * Error messages are shown in the UI, hence in French. */
export async function POST(request: Request) {
  const restaurantId = await getCurrentRestaurantId();
  if (!restaurantId) return Response.json({ error: "Aucun restaurant" }, { status: 401 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "Envoi invalide" }, { status: 400 });
  }
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (files.length === 0) return Response.json({ error: "Aucun fichier" }, { status: 400 });
  if (files.length > MAX_FILES) return Response.json({ error: `${MAX_FILES} fichiers maximum à la fois` }, { status: 400 });

  const deps = { store: storeFromEnv(), enqueueExtraction, scan: scannerFromEnv() };
  const result = { stored: 0, duplicates: 0, rejected: 0 };
  for (const file of files) {
    const r = await ingestDocument({
      restaurantId,
      data: Buffer.from(await file.arrayBuffer()),
      filename: file.name || "document",
      mimeType: file.type || "application/octet-stream",
      kind: "invoice",
      source: "upload",
    }, deps);
    if (r.status === "stored") result.stored++;
    else if (r.status === "duplicate") result.duplicates++;
    else result.rejected++;
  }
  return Response.json(result);
}

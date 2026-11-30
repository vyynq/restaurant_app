"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import { buttonStyles } from "@/components/ui";
import { cn } from "@/lib/format";

type Result = { stored: number; duplicates: number; rejected: number };

const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,image/heic,.xml";

function summary(r: Result) {
  const parts = [];
  if (r.stored) parts.push(`${r.stored} ajouté${r.stored > 1 ? "s" : ""}`);
  if (r.duplicates) parts.push(`${r.duplicates} déjà présent${r.duplicates > 1 ? "s" : ""}`);
  if (r.rejected) parts.push(`${r.rejected} refusé${r.rejected > 1 ? "s" : ""} (format ou taille)`);
  return parts.join(" · ");
}

/** Bouton + zone de dépôt : on peut cliquer ou glisser des fichiers n'importe où dans la zone. */
export function UploadZone() {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  async function upload(files: FileList | File[]) {
    const list = Array.from(files);
    if (list.length === 0) return;
    setBusy(true);
    setMessage(null);
    const body = new FormData();
    list.forEach((f) => body.append("files", f));
    try {
      const res = await fetch("/api/documents", { method: "POST", body });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Envoi impossible");
      setMessage({ text: summary(await res.json()) });
      startTransition(() => router.refresh());
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : "Envoi impossible", error: true });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); upload(e.dataTransfer.files); }}
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-8 text-center transition-colors",
        dragging ? "border-accent bg-accent-soft" : "border-border bg-bg-subtle",
      )}
    >
      <div className="mb-3 flex size-10 items-center justify-center rounded-lg border border-border bg-bg text-fg-muted">
        <Upload className="size-5" strokeWidth={1.75} />
      </div>
      <p className="text-sm font-medium">Déposez vos factures ici</p>
      <p className="mt-1 text-sm text-fg-muted">PDF, photo ou facture électronique XML · 20 Mo maximum</p>
      <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => e.target.files && upload(e.target.files)} />
      <button type="button" className={cn(buttonStyles.primary, "mt-4")} disabled={busy} onClick={() => input.current?.click()}>
        {busy ? "Envoi…" : "Choisir des fichiers"}
      </button>
      {message && (
        <p role="status" className={cn("mt-3 text-sm", message.error ? "text-red-600 dark:text-red-400" : "text-fg-muted")}>
          {message.text}
        </p>
      )}
    </div>
  );
}

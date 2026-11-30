import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { NavLinks, NavList } from "@/components/nav-links";
import { getCurrentRestaurantId } from "@/server/current-restaurant";
import { getRestaurant } from "@/server/queries";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Copilote", template: "%s · Copilote" },
  description: "La marge réelle de chaque plat, à partir de vos factures fournisseurs.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0c0e" },
  ],
};

function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex size-7 items-center justify-center rounded-lg bg-fg text-[13px] font-bold text-bg">C</div>
      <span className="text-[15px] font-semibold tracking-tight">Copilote</span>
    </div>
  );
}

async function RestaurantName() {
  await connection();
  const id = getCurrentRestaurantId();
  const r = id ? await getRestaurant(id) : null;
  return <span className="truncate">{r?.name ?? "Aucun restaurant"}</span>;
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className="h-full">
      <body className="flex min-h-full flex-col md:flex-row">
        {/* Barre latérale (ordinateur) */}
        <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-border bg-bg-subtle px-3 py-4 md:flex">
          <div className="px-2.5 pb-5"><Logo /></div>
          <div className="mx-1 mb-4 flex items-center gap-2 rounded-lg border border-border bg-bg px-2.5 py-2 text-[13px] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            <span className="size-2 shrink-0 rounded-full bg-accent" />
            <Suspense fallback={<span className="text-fg-muted">…</span>}><RestaurantName /></Suspense>
          </div>
          <Suspense fallback={<NavList />}><NavLinks /></Suspense>
          <p className="mt-auto px-2.5 text-xs text-fg-muted">Version de démonstration</p>
        </aside>

        {/* En-tête (mobile) */}
        <header className="sticky top-0 z-10 border-b border-border bg-bg/80 px-4 pt-3 pb-2 backdrop-blur md:hidden">
          <div className="mb-2"><Logo /></div>
          <Suspense fallback={<NavList orientation="horizontal" />}><NavLinks orientation="horizontal" /></Suspense>
        </header>

        <main className="min-w-0 flex-1">
          <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 sm:py-10">{children}</div>
        </main>
      </body>
    </html>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FileText, LayoutGrid, UtensilsCrossed } from "lucide-react";
import { cn } from "@/lib/format";

const ITEMS = [
  { href: "/", label: "Vue d'ensemble", icon: LayoutGrid },
  { href: "/documents", label: "Documents", icon: FileText },
  { href: "/carte", label: "Carte et marges", icon: UtensilsCrossed },
];

type Orientation = "vertical" | "horizontal";

/** Navigation avec l'élément actif mis en évidence (lit l'URL : à placer dans un Suspense). */
export function NavLinks({ orientation = "vertical" }: { orientation?: Orientation }) {
  return <NavList orientation={orientation} pathname={usePathname()} />;
}

/** Même navigation sans lecture de l'URL : repli affiché pendant le rendu. */
export function NavList({ orientation = "vertical", pathname = null }: { orientation?: Orientation; pathname?: string | null }) {
  const isActive = (href: string) =>
    pathname !== null && (href === "/" ? pathname === "/" : pathname.startsWith(href));

  return (
    <nav className={cn("flex gap-0.5", orientation === "vertical" ? "flex-col" : "flex-row overflow-x-auto")}>
      {ITEMS.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={isActive(href) ? "page" : undefined}
          className={cn(
            "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm whitespace-nowrap transition-colors",
            isActive(href)
              ? "bg-bg-muted font-medium text-fg"
              : "text-fg-muted hover:bg-bg-muted/60 hover:text-fg",
          )}
        >
          <Icon className="size-4 shrink-0" strokeWidth={1.75} />
          {label}
        </Link>
      ))}
    </nav>
  );
}

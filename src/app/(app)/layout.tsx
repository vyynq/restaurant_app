import { Suspense } from "react";
import { connection } from "next/server";
import { LogOut } from "lucide-react";
import { Logo } from "@/components/logo";
import { NavLinks, NavList } from "@/components/nav-links";
import { getCurrentContext } from "@/server/current-restaurant";
import { getRestaurant } from "@/server/queries";
import { signOutAction } from "@/app/(auth)/actions";

async function RestaurantName() {
  await connection();
  const ctx = await getCurrentContext();
  const r = ctx ? await getRestaurant(ctx.restaurantId) : null;
  return <span className="truncate">{r?.name ?? "—"}</span>;
}

async function UserMenu() {
  await connection();
  const ctx = await getCurrentContext();
  if (!ctx) return null;
  return (
    <div className="flex items-center gap-2 border-t border-border px-2.5 pt-3">
      <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-bg-muted text-xs font-medium uppercase">
        {ctx.user.name.slice(0, 1)}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium">{ctx.user.name}</p>
        <p className="truncate text-xs text-fg-muted">{ctx.user.email}</p>
      </div>
      <form action={signOutAction}>
        <button type="submit" title="Se déconnecter" aria-label="Se déconnecter"
          className="flex size-8 items-center justify-center rounded-md text-fg-muted transition hover:bg-bg-muted hover:text-fg">
          <LogOut className="size-4" strokeWidth={1.75} />
        </button>
      </form>
    </div>
  );
}

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      {/* Barre latérale (ordinateur) */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-border bg-bg-subtle px-3 py-4 md:flex">
        <div className="px-2.5 pb-5"><Logo /></div>
        <div className="mx-1 mb-4 flex items-center gap-2 rounded-lg border border-border bg-bg px-2.5 py-2 text-[13px] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <span className="size-2 shrink-0 rounded-full bg-accent" />
          <Suspense fallback={<span className="text-fg-muted">…</span>}><RestaurantName /></Suspense>
        </div>
        <Suspense fallback={<NavList />}><NavLinks /></Suspense>
        <div className="mt-auto"><Suspense><UserMenu /></Suspense></div>
      </aside>

      {/* En-tête (mobile) */}
      <header className="sticky top-0 z-10 border-b border-border bg-bg/80 px-4 pt-3 pb-2 backdrop-blur md:hidden">
        <div className="mb-2 flex items-center justify-between">
          <Logo />
          <form action={signOutAction}>
            <button type="submit" aria-label="Se déconnecter" className="flex size-8 items-center justify-center rounded-md text-fg-muted">
              <LogOut className="size-4" />
            </button>
          </form>
        </div>
        <Suspense fallback={<NavList orientation="horizontal" />}><NavLinks orientation="horizontal" /></Suspense>
      </header>

      <main className="min-w-0 flex-1">
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 sm:py-10">{children}</div>
      </main>
    </div>
  );
}

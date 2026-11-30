// Shared UI primitives. Deliberately few: restraint comes from consistency.
// Visible texts across the app are in French (product for French restaurants).
import type { ReactNode } from "react";
import { cn } from "@/lib/format";

export function PageHeader({ title, description, actions }: {
  title: string; description?: ReactNode; actions?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-fg-muted">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, action, children, className, flush }: {
  title?: string; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean;
}) {
  return (
    <section className={cn("rounded-xl border border-border bg-bg shadow-[0_1px_2px_rgba(0,0,0,0.04)]", className)}>
      {title && (
        <header className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="text-sm font-medium">{title}</h2>
          {action}
        </header>
      )}
      <div className={flush ? "" : "p-5"}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, tone }: {
  label: string; value: string; hint?: string; tone?: "good" | "bad";
}) {
  return (
    <div className="rounded-xl border border-border bg-bg p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <p className="text-[13px] text-fg-muted">{label}</p>
      <p className={cn(
        "mt-2 text-2xl font-semibold tracking-tight tabular-nums",
        tone === "good" && "text-accent",
        tone === "bad" && "text-red-600 dark:text-red-400",
      )}>
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-fg-muted">{hint}</p>}
    </div>
  );
}

const BADGE_TONES = {
  neutral: "bg-bg-muted text-fg-muted ring-border",
  green: "bg-accent-soft text-accent ring-accent/20",
  amber: "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-400/20",
  red: "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-400/20",
  blue: "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-400/20",
} as const;

export type BadgeTone = keyof typeof BADGE_TONES;

export function Badge({ tone = "neutral", children, dot }: { tone?: BadgeTone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={cn(
      "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset",
      BADGE_TONES[tone],
    )}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

export function EmptyState({ icon, title, description, action }: {
  icon: ReactNode; title: string; description: string; action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-4 flex size-10 items-center justify-center rounded-lg border border-border bg-bg-subtle text-fg-muted">
        {icon}
      </div>
      <p className="text-sm font-medium">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-fg-muted">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-bg-muted", className)} />;
}

export const buttonStyles = {
  primary:
    "inline-flex h-9 items-center gap-2 rounded-lg bg-fg px-3.5 text-sm font-medium text-bg shadow-sm transition hover:opacity-90 disabled:opacity-50",
  secondary:
    "inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-bg px-3.5 text-sm font-medium shadow-sm transition hover:bg-bg-subtle disabled:opacity-50",
  ghost:
    "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm text-fg-muted transition hover:bg-bg-muted hover:text-fg",
};

/** Data table: quiet header, rows separated by a hairline. */
export function Table({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm [&_tbody_tr:last-child_td]:border-b-0">{children}</table>
    </div>
  );
}

export function Th({ children, align = "left", className }: { children?: ReactNode; align?: "left" | "right"; className?: string }) {
  return (
    <th className={cn(
      "border-b border-border px-5 py-2.5 text-xs font-medium text-fg-muted whitespace-nowrap",
      align === "right" ? "text-right" : "text-left",
      className,
    )}>
      {children}
    </th>
  );
}

export function Td({ children, align = "left", className }: { children?: ReactNode; align?: "left" | "right"; className?: string }) {
  return (
    <td className={cn(
      "border-b border-border px-5 py-3 align-middle",
      align === "right" && "text-right tabular-nums",
      className,
    )}>
      {children}
    </td>
  );
}

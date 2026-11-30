import { Logo } from "@/components/logo";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-bg-subtle px-4 py-12">
      <div className="mb-8"><Logo /></div>
      <div className="w-full max-w-sm rounded-2xl border border-border bg-bg p-7 shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
        {children}
      </div>
      <p className="mt-8 max-w-sm text-center text-xs text-fg-muted">
        Vos données restent les vôtres : hébergées en Europe, jamais revendues, exportables à tout moment.
      </p>
    </div>
  );
}

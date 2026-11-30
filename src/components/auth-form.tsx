"use client";

import { useActionState } from "react";
import { buttonStyles } from "@/components/ui";
import { cn } from "@/lib/format";
import type { FormState } from "@/app/(auth)/actions";

export interface Field {
  name: string;
  label: string;
  type?: string;
  autoComplete?: string;
  hint?: string;
}

/** Formulaire d'authentification générique, branché sur une Server Action. */
export function AuthForm({ action, fields, submit, pendingLabel, hidden }: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  fields: Field[];
  submit: string;
  pendingLabel: string;
  hidden?: Record<string, string>;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {fields.map((f) => (
        <div key={f.name}>
          <label htmlFor={f.name} className="mb-1.5 block text-[13px] font-medium">{f.label}</label>
          <input
            id={f.name}
            name={f.name}
            type={f.type ?? "text"}
            autoComplete={f.autoComplete}
            defaultValue={f.type === "password" ? undefined : state?.fields?.[f.name]}
            required
            className="h-10 w-full rounded-lg border border-border bg-bg px-3 text-sm shadow-[0_1px_2px_rgba(0,0,0,0.04)] outline-none transition placeholder:text-fg-muted focus:border-ring focus:ring-3 focus:ring-ring/20"
          />
          {f.hint && <p className="mt-1.5 text-xs text-fg-muted">{f.hint}</p>}
        </div>
      ))}
      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className={cn(buttonStyles.primary, "h-10 w-full justify-center")}>
        {pending ? pendingLabel : submit}
      </button>
    </form>
  );
}

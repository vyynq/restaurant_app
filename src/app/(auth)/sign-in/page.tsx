import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { signInAction } from "@/app/(auth)/actions";

export const metadata: Metadata = { title: "Connexion" };

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <>
      <h1 className="text-lg font-semibold tracking-tight">Connexion</h1>
      <p className="mt-1 mb-6 text-sm text-fg-muted">Retrouvez vos marges et vos documents.</p>
      <Suspense fallback={<SignInForm next="/" />}>
        <SignInFormWithNext searchParams={searchParams} />
      </Suspense>
      <p className="mt-6 text-center text-sm text-fg-muted">
        Pas encore de compte ?{" "}
        <Link href="/sign-up" className="font-medium text-fg underline-offset-4 hover:underline">Créer un compte</Link>
      </p>
    </>
  );
}

async function SignInFormWithNext({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { next } = await searchParams;
  return <SignInForm next={typeof next === "string" ? next : "/"} />;
}

function SignInForm({ next }: { next: string }) {
  return (
    <AuthForm
      action={signInAction}
      hidden={{ next }}
      submit="Se connecter"
      pendingLabel="Connexion…"
      fields={[
        { name: "email", label: "Adresse e-mail", type: "email", autoComplete: "email" },
        { name: "password", label: "Mot de passe", type: "password", autoComplete: "current-password" },
      ]}
    />
  );
}

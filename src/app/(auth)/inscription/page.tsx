import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { signUpAction } from "@/app/(auth)/actions";

export const metadata: Metadata = { title: "Créer un compte" };

export default function SignUpPage() {
  return (
    <>
      <h1 className="text-lg font-semibold tracking-tight">Créer un compte</h1>
      <p className="mt-1 mb-6 text-sm text-fg-muted">Gratuit, sans carte bancaire. Prêt en une minute.</p>
      <AuthForm
        action={signUpAction}
        submit="Créer mon compte"
        pendingLabel="Création…"
        fields={[
          { name: "name", label: "Votre nom", autoComplete: "name" },
          { name: "restaurant", label: "Nom du restaurant", autoComplete: "organization" },
          { name: "email", label: "Adresse e-mail", type: "email", autoComplete: "email" },
          { name: "password", label: "Mot de passe", type: "password", autoComplete: "new-password", hint: "10 caractères minimum." },
        ]}
      />
      <p className="mt-6 text-center text-sm text-fg-muted">
        Déjà un compte ?{" "}
        <Link href="/connexion" className="font-medium text-fg underline-offset-4 hover:underline">Se connecter</Link>
      </p>
    </>
  );
}

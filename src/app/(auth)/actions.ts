"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { APIError } from "better-auth/api";
import { z } from "zod";
import { auth } from "@/server/auth";
import { createRestaurantForUser } from "@/server/accounts";

export type FormState = { error?: string; fields?: Record<string, string> } | undefined;

/** N'autorise qu'un chemin interne : empêche les redirections ouvertes vers un autre site. */
function safeNext(value: FormDataEntryValue | null): string {
  const v = typeof value === "string" ? value : "";
  return v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : "/";
}

const SignUp = z.object({
  name: z.string().trim().min(2, "Indiquez votre nom.").max(80),
  restaurant: z.string().trim().min(2, "Indiquez le nom de votre restaurant.").max(120),
  email: z.email("Adresse e-mail invalide.").trim().toLowerCase(),
  password: z.string().min(10, "Le mot de passe doit faire au moins 10 caractères.").max(128),
});

export async function signUpAction(_: FormState, form: FormData): Promise<FormState> {
  const raw = Object.fromEntries(["name", "restaurant", "email", "password"].map((k) => [k, String(form.get(k) ?? "")]));
  const parsed = SignUp.safeParse(raw);
  const fields = { name: raw.name, restaurant: raw.restaurant, email: raw.email };
  if (!parsed.success) return { error: parsed.error.issues[0].message, fields };

  const { name, restaurant, email, password } = parsed.data;
  let userId: string;
  try {
    const res = await auth.api.signUpEmail({ body: { name, email, password }, headers: await headers() });
    userId = res.user.id;
  } catch (e) {
    if (e instanceof APIError) {
      // Même message que l'adresse existe ou non : on ne révèle pas qui est inscrit.
      return { error: "Inscription impossible avec ces informations. Si vous avez déjà un compte, connectez-vous.", fields };
    }
    throw e;
  }
  await createRestaurantForUser(userId, restaurant);
  redirect("/");
}

const SignIn = z.object({
  email: z.email().trim().toLowerCase(),
  password: z.string().min(1).max(128),
});

export async function signInAction(_: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "");
  const parsed = SignIn.safeParse({ email, password: form.get("password") });
  if (!parsed.success) return { error: "E-mail ou mot de passe incorrect.", fields: { email } };

  try {
    await auth.api.signInEmail({ body: parsed.data, headers: await headers() });
  } catch (e) {
    if (e instanceof APIError) {
      const tooMany = e.statusCode === 429;
      return {
        error: tooMany ? "Trop de tentatives. Réessayez dans une minute." : "E-mail ou mot de passe incorrect.",
        fields: { email },
      };
    }
    throw e;
  }
  redirect(safeNext(form.get("suite")));
}

export async function signOutAction() {
  await auth.api.signOut({ headers: await headers() });
  redirect("/connexion");
}

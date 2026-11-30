import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/server/auth";
import { membershipForUser, type Role } from "@/server/accounts";

export interface CurrentContext {
  user: { id: string; name: string; email: string };
  restaurantId: string;
  role: Role;
}

/** Session et restaurant de la requête courante, ou null si non connecté / sans restaurant. */
export async function getCurrentContext(): Promise<CurrentContext | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const m = await membershipForUser(session.user.id);
  if (!m) return null;
  return {
    user: { id: session.user.id, name: session.user.name, email: session.user.email },
    restaurantId: m.restaurantId,
    role: m.role,
  };
}

/** Pour les pages : redirige vers la connexion si besoin. */
export async function requireContext(): Promise<CurrentContext> {
  const ctx = await getCurrentContext();
  if (!ctx) redirect("/connexion");
  return ctx;
}

/** Pour les routes d'API : identifiant du restaurant, ou null (→ 401). */
export async function getCurrentRestaurantId(): Promise<string | null> {
  return (await getCurrentContext())?.restaurantId ?? null;
}

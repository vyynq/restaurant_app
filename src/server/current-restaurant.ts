import "server-only";

/**
 * Restaurant de la session. TEMPORAIRE : en attendant l'authentification, c'est le restaurant
 * de démo défini dans l'environnement. Toutes les pages passent par ici : quand l'auth arrivera,
 * seul ce fichier changera.
 */
export function getCurrentRestaurantId(): string | null {
  return process.env.DEMO_RESTAURANT_ID || null;
}

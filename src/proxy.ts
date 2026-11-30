import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

/**
 * Redirection rapide vers la connexion quand il n'y a aucun cookie de session.
 * Ce n'est PAS la vérification de sécurité : chaque page et chaque route d'API
 * valide la session côté serveur (getCurrentContext). Ici, on évite juste un aller-retour.
 */
export function proxy(request: NextRequest) {
  if (!getSessionCookie(request)) {
    const url = new URL("/connexion", request.url);
    if (request.nextUrl.pathname !== "/") url.searchParams.set("suite", request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // Tout sauf : API, pages de connexion/inscription, fichiers statiques de Next.
  matcher: ["/((?!api|connexion|inscription|_next/static|_next/image|favicon.ico).*)"],
};

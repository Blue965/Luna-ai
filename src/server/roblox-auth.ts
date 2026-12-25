/**
 * Routes serveur du parcours « Se connecter avec Roblox » :
 *   GET /api/auth/roblox/start    -> redirection OAuth Roblox (PKCE S256)
 *   GET /api/auth/roblox/callback -> échange du code, compte Clerk, ticket
 *   GET /api/auth/roblox/ticket   -> récupère le ticket Clerk une seule fois
 *
 * Le jeton de session Clerk n'est jamais exposé dans l'URL : il transite par
 * un cookie HttpOnly courte durée, consommé par la page /auth/roblox/complete.
 */
import { clerkClient } from "@clerk/tanstack-react-start/server";
import { ensureProfile } from "@/server/auth";
import { rateLimit } from "@/server/rate-limit";
import { consumeDesktopHandoff, storeDesktopHandoff } from "@/server/desktop-handoff";
import {
  ROBLOX_OAUTH_COOKIE_PATH,
  ROBLOX_OAUTH_STATE_COOKIE,
  ROBLOX_OAUTH_STATE_TTL_MS,
  ROBLOX_OAUTH_TICKET_COOKIE,
  ROBLOX_OAUTH_TICKET_TTL_SECONDS,
  buildRobloxAuthorizeUrl,
  createPkcePair,
  encodeOAuthStateCookie,
  exchangeRobloxCode,
  fetchRobloxUserInfo,
  getRobloxOAuthConfig,
  hashDesktopChallenge,
  isSecureRequest,
  isValidDesktopChallenge,
  parseCookieHeader,
  peekOAuthStateDesktopHash,
  publicRequestOrigin,
  randomBase64Url,
  serializeCookie,
  syntheticEmailForRoblox,
  validateOAuthStateCookie,
  type RobloxProfile,
} from "@/server/roblox-oauth";

function cookieForRequest(
  request: Request,
  name: string,
  value: string,
  maxAgeSeconds: number,
): string {
  return serializeCookie(name, value, {
    maxAge: maxAgeSeconds,
    path: ROBLOX_OAUTH_COOKIE_PATH,
    secure: isSecureRequest(request),
    httpOnly: true,
    sameSite: "Lax",
  });
}

function baseRedirectHeaders(location: string, cookies: string[]): Headers {
  const headers = new Headers({
    Location: location,
    "Cache-Control": "no-store",
    Pragma: "no-cache",
    "Referrer-Policy": "no-referrer",
  });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return headers;
}

function completeUrl(request: Request, errorCode: string | null, desktop = false): string {
  const url = new URL("/auth/roblox/complete", publicRequestOrigin(request));
  if (desktop) url.searchParams.set("desktop", "1");
  if (errorCode) url.searchParams.set("error", errorCode);
  return url.toString();
}

function redirectToComplete(
  request: Request,
  errorCode: string | null,
  cookies: string[],
  desktop = false,
): Response {
  return new Response(null, {
    status: 302,
    headers: baseRedirectHeaders(completeUrl(request, errorCode, desktop), cookies),
  });
}

/** Retrouve le compte Clerk lié au `sub` Roblox, ou le crée une seule fois. */
async function findOrCreateRobloxClerkUser(profile: RobloxProfile): Promise<{ id: string }> {
  const client = clerkClient();
  const metadata = {
    authProvider: "roblox",
    robloxUserId: profile.robloxUserId,
    robloxUsername: profile.username,
    robloxDisplayName: profile.displayName,
    robloxAvatarUrl: profile.avatarUrl,
  };

  const findExisting = async () => {
    const list = await client.users.getUserList({
      externalId: [profile.robloxUserId],
      limit: 1,
    });
    return list.data.find((user) => user.externalId === profile.robloxUserId) ?? null;
  };

  const existing = await findExisting();
  if (existing) {
    await client.users.updateUserMetadata(existing.id, { privateMetadata: metadata });
    return existing;
  }

  try {
    return await client.users.createUser({
      externalId: profile.robloxUserId,
      // Clerk exige une adresse email dans cet environnement. L'adresse est
      // synthétique, réservée, sans boîte mail : seul Roblox OAuth identifie ce compte.
      emailAddress: [syntheticEmailForRoblox(profile.robloxUserId)],
      emailAddressIdentificationStatus: ["reserved"],
      firstName: profile.displayName.slice(0, 60) || profile.username.slice(0, 60) || "Joueur Roblox",
      skipPasswordRequirement: true,
      privateMetadata: metadata,
    });
  } catch (error) {
    // Course possible entre deux callbacks simultanés : on relit avant d'échouer.
    const raced = await findExisting().catch(() => null);
    if (raced) {
      await client.users.updateUserMetadata(raced.id, { privateMetadata: metadata });
      return raced;
    }
    throw error;
  }
}

/** Démarre le parcours OAuth Roblox (Authorization Code + PKCE S256). */
export async function robloxOAuthStart(request: Request): Promise<Response> {
  const clearState = cookieForRequest(request, ROBLOX_OAUTH_STATE_COOKIE, "", 0);
  const desktopChallenge = new URL(request.url).searchParams.get("desktop");
  let desktopHash: string | null = null;
  if (desktopChallenge !== null) {
    if (!isValidDesktopChallenge(desktopChallenge)) {
      return redirectToComplete(request, "invalid_desktop", [clearState], true);
    }
    desktopHash = await hashDesktopChallenge(desktopChallenge);
  }
  const config = getRobloxOAuthConfig(request);
  if (!config) {
    return redirectToComplete(request, "not_configured", [clearState], desktopChallenge !== null);
  }

  const { verifier, challenge } = await createPkcePair();
  const state = randomBase64Url(32);
  const cookieValue = encodeOAuthStateCookie(state, verifier, Date.now(), desktopHash);
  const authorizeUrl = buildRobloxAuthorizeUrl(config, {
    state,
    codeChallenge: challenge,
  });
  const stateCookie = cookieForRequest(
    request,
    ROBLOX_OAUTH_STATE_COOKIE,
    cookieValue,
    Math.floor(ROBLOX_OAUTH_STATE_TTL_MS / 1000),
  );

  return new Response(null, {
    status: 302,
    headers: baseRedirectHeaders(authorizeUrl, [stateCookie]),
  });
}

/** Callback Roblox : valide l'état, échange le code et ouvre une session Clerk. */
export async function robloxOAuthCallback(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const clearState = cookieForRequest(request, ROBLOX_OAUTH_STATE_COOKIE, "", 0);
  const cookies = parseCookieHeader(request.headers.get("cookie"));
  const earlyDesktop = peekOAuthStateDesktopHash(cookies[ROBLOX_OAUTH_STATE_COOKIE]) !== null;

  const config = getRobloxOAuthConfig(request);
  if (!config) return redirectToComplete(request, "not_configured", [clearState], earlyDesktop);

  const providerError = url.searchParams.get("error");
  if (providerError) {
    const code = providerError === "access_denied" ? "denied" : "authorization_failed";
    return redirectToComplete(request, code, [clearState], earlyDesktop);
  }

  const code = url.searchParams.get("code");
  const returnedState = url.searchParams.get("state");
  if (!code || !returnedState) {
    return redirectToComplete(request, "invalid_callback", [clearState], earlyDesktop);
  }

  const validation = validateOAuthStateCookie(
    cookies[ROBLOX_OAUTH_STATE_COOKIE],
    returnedState,
  );
  if (!validation.ok) {
    console.error("[roblox-oauth] validation d'état échouée :", validation.reason);
    return redirectToComplete(request, "invalid_state", [clearState], earlyDesktop);
  }
  const desktopHash = validation.desktopHash ?? null;
  const desktop = desktopHash !== null;

  const tokenResult = await exchangeRobloxCode({
    config,
    code,
    codeVerifier: validation.codeVerifier,
  });
  if (!tokenResult.ok) {
    console.error(
      "[roblox-oauth] échange du code refusé :",
      tokenResult.reason,
      tokenResult.status ?? "",
    );
    return redirectToComplete(request, "exchange_failed", [clearState], desktop);
  }

  const userInfo = await fetchRobloxUserInfo(tokenResult.accessToken);
  if (!userInfo.ok) {
    console.error(
      "[roblox-oauth] profil Roblox indisponible :",
      userInfo.reason,
      userInfo.status ?? "",
    );
    return redirectToComplete(request, "profile_failed", [clearState], desktop);
  }

  let clerkUserId: string;
  try {
    const clerkUser = await findOrCreateRobloxClerkUser(userInfo.profile);
    clerkUserId = clerkUser.id;
  } catch (error) {
    console.error(
      "[roblox-oauth] synchronisation du compte Clerk impossible :",
      error instanceof Error ? error.message : "erreur inconnue",
    );
    return redirectToComplete(request, "account_unavailable", [clearState], desktop);
  }

  let ticket: string;
  try {
    const signInToken = await clerkClient().signInTokens.createSignInToken({
      userId: clerkUserId,
      expiresInSeconds: ROBLOX_OAUTH_TICKET_TTL_SECONDS,
    });
    ticket = signInToken.token;
  } catch (error) {
    console.error(
      "[roblox-oauth] création du ticket Clerk impossible :",
      error instanceof Error ? error.message : "erreur inconnue",
    );
    return redirectToComplete(request, "session_failed", [clearState], desktop);
  }
  if (!ticket) return redirectToComplete(request, "session_failed", [clearState], desktop);

  if (desktopHash) {
    try {
      const profile = await ensureProfile(clerkUserId, null, {
        pseudo: userInfo.profile.username,
        full_name: userInfo.profile.displayName,
        avatar_url: userInfo.profile.avatarUrl,
      });
      if (!profile) throw new Error("profil indisponible");
      const stored = await storeDesktopHandoff(clerkUserId, desktopHash, ticket);
      if (!stored) throw new Error("profil introuvable");
    } catch (error) {
      console.error(
        "[roblox-oauth] dépôt du handoff desktop impossible :",
        error instanceof Error ? error.message : "erreur inconnue",
      );
      return redirectToComplete(request, "desktop_handoff_failed", [clearState], true);
    }
    return redirectToComplete(request, null, [clearState], true);
  }

  const ticketCookie = cookieForRequest(
    request,
    ROBLOX_OAUTH_TICKET_COOKIE,
    ticket,
    ROBLOX_OAUTH_TICKET_TTL_SECONDS,
  );
  return redirectToComplete(request, null, [clearState, ticketCookie]);
}

/** Polling Luna Desktop : consomme une seule fois le ticket associé au challenge. */
export async function robloxDesktopHandoff(request: Request): Promise<Response> {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    Pragma: "no-cache",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  });
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json(
      { error: "Corps JSON invalide.", code: "INVALID_BODY" },
      { status: 400, headers },
    );
  }
  const challenge =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>).challenge
      : undefined;
  if (!isValidDesktopChallenge(challenge)) {
    return Response.json(
      { error: "Challenge desktop invalide.", code: "INVALID_CHALLENGE" },
      { status: 400, headers },
    );
  }

  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const clientKey = forwarded || request.headers.get("x-real-ip")?.trim() || "local";
  if (!rateLimit(`roblox-handoff:${clientKey}`, 120, 60_000).ok) {
    return Response.json(
      { error: "Trop de tentatives. Patiente quelques secondes.", code: "RATE_LIMITED" },
      { status: 429, headers },
    );
  }

  let ticket: string | null;
  try {
    ticket = await consumeDesktopHandoff(challenge);
  } catch (error) {
    console.error(
      "[roblox-oauth] lecture du handoff desktop impossible :",
      error instanceof Error ? error.message : "erreur inconnue",
    );
    return Response.json(
      { error: "Service de connexion momentanément indisponible.", code: "HANDOFF_UNAVAILABLE" },
      { status: 503, headers },
    );
  }
  if (!ticket) {
    return Response.json(
      { error: "Connexion Roblox en attente ou expirée.", code: "PENDING" },
      { status: 404, headers },
    );
  }
  return Response.json({ ticket }, { headers });
}

/** Livre le ticket Clerk une seule fois au navigateur, puis efface le cookie. */
export async function robloxOAuthTicket(request: Request): Promise<Response> {
  const cookies = parseCookieHeader(request.headers.get("cookie"));
  const ticket = cookies[ROBLOX_OAUTH_TICKET_COOKIE];
  const clearTicket = cookieForRequest(request, ROBLOX_OAUTH_TICKET_COOKIE, "", 0);
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    Pragma: "no-cache",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    Vary: "Cookie",
  });
  headers.append("Set-Cookie", clearTicket);

  if (!ticket) {
    return Response.json(
      {
        error: "Session de connexion expirée. Relance la connexion avec Roblox.",
        code: "TICKET_MISSING",
      },
      { status: 404, headers },
    );
  }
  return Response.json({ ticket }, { headers });
}

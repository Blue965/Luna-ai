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
  isSecureRequest,
  parseCookieHeader,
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

function completeUrl(request: Request, errorCode: string | null): string {
  const url = new URL("/auth/roblox/complete", publicRequestOrigin(request));
  if (errorCode) url.searchParams.set("error", errorCode);
  return url.toString();
}

function redirectToComplete(
  request: Request,
  errorCode: string | null,
  cookies: string[],
): Response {
  return new Response(null, {
    status: 302,
    headers: baseRedirectHeaders(completeUrl(request, errorCode), cookies),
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
  const config = getRobloxOAuthConfig(request);
  if (!config) return redirectToComplete(request, "not_configured", [clearState]);

  const { verifier, challenge } = await createPkcePair();
  const state = randomBase64Url(32);
  const cookieValue = encodeOAuthStateCookie(state, verifier);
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

  const config = getRobloxOAuthConfig(request);
  if (!config) return redirectToComplete(request, "not_configured", [clearState]);

  const providerError = url.searchParams.get("error");
  if (providerError) {
    const code = providerError === "access_denied" ? "denied" : "authorization_failed";
    return redirectToComplete(request, code, [clearState]);
  }

  const code = url.searchParams.get("code");
  const returnedState = url.searchParams.get("state");
  if (!code || !returnedState) {
    return redirectToComplete(request, "invalid_callback", [clearState]);
  }

  const cookies = parseCookieHeader(request.headers.get("cookie"));
  const validation = validateOAuthStateCookie(
    cookies[ROBLOX_OAUTH_STATE_COOKIE],
    returnedState,
  );
  if (!validation.ok) {
    console.error("[roblox-oauth] validation d'état échouée :", validation.reason);
    return redirectToComplete(request, "invalid_state", [clearState]);
  }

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
    return redirectToComplete(request, "exchange_failed", [clearState]);
  }

  const userInfo = await fetchRobloxUserInfo(tokenResult.accessToken);
  if (!userInfo.ok) {
    console.error(
      "[roblox-oauth] profil Roblox indisponible :",
      userInfo.reason,
      userInfo.status ?? "",
    );
    return redirectToComplete(request, "profile_failed", [clearState]);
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
    return redirectToComplete(request, "account_unavailable", [clearState]);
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
    return redirectToComplete(request, "session_failed", [clearState]);
  }
  if (!ticket) return redirectToComplete(request, "session_failed", [clearState]);

  const ticketCookie = cookieForRequest(
    request,
    ROBLOX_OAUTH_TICKET_COOKIE,
    ticket,
    ROBLOX_OAUTH_TICKET_TTL_SECONDS,
  );
  return redirectToComplete(request, null, [clearState, ticketCookie]);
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

/**
 * Briques OAuth 2.0 / OpenID Connect officielles de Roblox (Authorization Code +
 * PKCE S256) utilisées par le serveur Luna. Module volontairement sans
 * dépendance à Clerk/Neon pour rester testable et exécutable sur tous les
 * runtimes (Web Crypto uniquement, aucun `node:crypto`).
 */

export const ROBLOX_AUTHORIZE_URL = "https://apis.roblox.com/oauth/v1/authorize";
export const ROBLOX_TOKEN_URL = "https://apis.roblox.com/oauth/v1/token";
export const ROBLOX_USERINFO_URL = "https://apis.roblox.com/oauth/v1/userinfo";
export const ROBLOX_OAUTH_SCOPE = "openid profile";
export const ROBLOX_OAUTH_STATE_COOKIE = "luna_roblox_oauth";
export const ROBLOX_OAUTH_TICKET_COOKIE = "luna_roblox_ticket";
export const ROBLOX_OAUTH_COOKIE_PATH = "/api/auth/roblox";
export const ROBLOX_OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
export const ROBLOX_OAUTH_TICKET_TTL_SECONDS = 120;
export const ROBLOX_DESKTOP_HANDOFF_TTL_MS = 180 * 1000;
export const ROBLOX_SYNTHETIC_EMAIL_DOMAIN = "luna-studio-ai.vercel.app";

/** Secret 256 bits transmis par Luna Desktop (base64url, 43 caractères). */
export const DESKTOP_AUTH_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function isValidDesktopChallenge(value: unknown): value is string {
  return typeof value === "string" && DESKTOP_AUTH_CHALLENGE_PATTERN.test(value);
}

/** Empreinte SHA-256 base64url du challenge desktop (jamais le secret en clair). */
export async function hashDesktopChallenge(challenge: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(challenge));
  return base64UrlEncode(new Uint8Array(digest));
}

export type RobloxEnv = Record<string, string | undefined>;

export interface RobloxOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface RobloxProfile {
  robloxUserId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  profileUrl: string | null;
}

function trimmedEnv(env: RobloxEnv, key: string): string {
  const value = env[key];
  return typeof value === "string" ? value.trim() : "";
}

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** Origine publique de la requête (respecte les en-têtes de proxy inversé). */
export function publicRequestOrigin(request: Request): string {
  const requestUrl = new URL(request.url);
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();

  if (forwardedHost && /^[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(forwardedHost)) {
    const proto =
      forwardedProto === "https" || forwardedProto === "http"
        ? forwardedProto
        : requestUrl.protocol.replace(":", "");
    return `${proto}://${forwardedHost}`;
  }
  return requestUrl.origin;
}

function resolveRedirectUri(request: Request, env: RobloxEnv): string | null {
  const configured = trimmedEnv(env, "ROBLOX_OAUTH_REDIRECT_URI");
  if (configured) return isValidHttpUrl(configured) ? configured : null;
  return `${publicRequestOrigin(request)}/api/auth/roblox/callback`;
}

/** Vrai si les identifiants OAuth Roblox sont présents (et l'URI de redirection valide). */
export function isRobloxOAuthConfigured(env: RobloxEnv = process.env): boolean {
  if (!trimmedEnv(env, "ROBLOX_OAUTH_CLIENT_ID") || !trimmedEnv(env, "ROBLOX_OAUTH_CLIENT_SECRET")) {
    return false;
  }
  const redirectUri = trimmedEnv(env, "ROBLOX_OAUTH_REDIRECT_URI");
  return !redirectUri || isValidHttpUrl(redirectUri);
}

export function getRobloxOAuthConfig(
  request: Request,
  env: RobloxEnv = process.env,
): RobloxOAuthConfig | null {
  const clientId = trimmedEnv(env, "ROBLOX_OAUTH_CLIENT_ID");
  const clientSecret = trimmedEnv(env, "ROBLOX_OAUTH_CLIENT_SECRET");
  if (!clientId || !clientSecret) return null;
  const redirectUri = resolveRedirectUri(request, env);
  if (!redirectUri) return null;
  return { clientId, clientSecret, redirectUri };
}

/* ------------------------------- PKCE ------------------------------- */

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("invalid base64url");
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function randomBase64Url(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export async function createCodeChallenge(codeVerifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier));
  return base64UrlEncode(new Uint8Array(digest));
}

export async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  // 32 octets aléatoires => 43 caractères base64url, conforme RFC 7636 (43 à 128).
  const verifier = randomBase64Url(32);
  const challenge = await createCodeChallenge(verifier);
  return { verifier, challenge };
}

/* --------------------------- Cookie d'état -------------------------- */

interface OAuthStatePayload {
  state: string;
  verifier: string;
  issuedAt: number;
  desktopHash?: string;
}

export function encodeOAuthStateCookie(
  state: string,
  codeVerifier: string,
  now: number = Date.now(),
  desktopHash?: string | null,
): string {
  const payload: OAuthStatePayload = { state, verifier: codeVerifier, issuedAt: now };
  if (desktopHash && DESKTOP_AUTH_CHALLENGE_PATTERN.test(desktopHash)) {
    payload.desktopHash = desktopHash;
  }
  return base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
}

function decodeOAuthStatePayload(cookieValue: string | null | undefined): OAuthStatePayload | null {
  if (!cookieValue) return null;
  try {
    const decoded = new TextDecoder().decode(base64UrlDecode(cookieValue));
    const parsed: unknown = JSON.parse(decoded);
    if (!parsed || typeof parsed !== "object") return null;
    const data = parsed as Record<string, unknown>;
    if (
      typeof data.state !== "string" ||
      !data.state ||
      typeof data.verifier !== "string" ||
      data.verifier.length < 43 ||
      typeof data.issuedAt !== "number" ||
      !Number.isFinite(data.issuedAt)
    ) {
      return null;
    }
    const payload: OAuthStatePayload = {
      state: data.state,
      verifier: data.verifier,
      issuedAt: data.issuedAt,
    };
    if (typeof data.desktopHash === "string" && DESKTOP_AUTH_CHALLENGE_PATTERN.test(data.desktopHash)) {
      payload.desktopHash = data.desktopHash;
    }
    return payload;
  } catch {
    return null;
  }
}

/**
 * Lit uniquement l'empreinte desktop du cookie d'état, sans valider l'état.
 * Sert à rediriger proprement les erreurs OAuth vers le parcours desktop.
 */
export function peekOAuthStateDesktopHash(cookieValue: string | null | undefined): string | null {
  return decodeOAuthStatePayload(cookieValue)?.desktopHash ?? null;
}

export type OAuthStateValidation =
  | { ok: true; codeVerifier: string; state: string; desktopHash?: string }
  | { ok: false; reason: "missing" | "invalid" | "expired" | "state_mismatch" };

function constantTimeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export function validateOAuthStateCookie(
  cookieValue: string | null | undefined,
  returnedState: string | null | undefined,
  now: number = Date.now(),
): OAuthStateValidation {
  if (!cookieValue) return { ok: false, reason: "missing" };
  const payload = decodeOAuthStatePayload(cookieValue);
  if (!payload) return { ok: false, reason: "invalid" };

  const age = now - payload.issuedAt;
  if (age > ROBLOX_OAUTH_STATE_TTL_MS || age < -10_000) return { ok: false, reason: "expired" };
  if (!returnedState || !constantTimeEqual(payload.state, returnedState)) {
    return { ok: false, reason: "state_mismatch" };
  }
  const result: { ok: true; codeVerifier: string; state: string; desktopHash?: string } = {
    ok: true,
    codeVerifier: payload.verifier,
    state: payload.state,
  };
  if (payload.desktopHash) result.desktopHash = payload.desktopHash;
  return result;
}

/* ----------------------------- Cookies ------------------------------ */

export interface CookieSerializeOptions {
  maxAge: number;
  path?: string;
  secure: boolean;
  httpOnly?: boolean;
  sameSite?: "Lax" | "Strict" | "None";
}

export function serializeCookie(
  name: string,
  value: string,
  options: CookieSerializeOptions,
): string {
  const maxAge = Math.max(0, Math.floor(options.maxAge));
  const parts = [
    `${name}=${value}`,
    `Path=${options.path ?? "/"}`,
    `Max-Age=${maxAge}`,
  ];
  if (maxAge === 0) parts.push("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
  if (options.httpOnly !== false) parts.push("HttpOnly");
  if (options.secure) parts.push("Secure");
  parts.push(`SameSite=${options.sameSite ?? "Lax"}`);
  return parts.join("; ");
}

export function parseCookieHeader(header: string | null): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    if (!name || name in cookies) continue;
    let value = part.slice(index + 1).trim();
    try {
      value = decodeURIComponent(value);
    } catch {
      // Valeur brute si le pourcentage-encodage est invalide.
    }
    cookies[name] = value;
  }
  return cookies;
}

export function isSecureRequest(request: Request): boolean {
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto) return forwardedProto === "https";
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

/* --------------------------- Requête OAuth -------------------------- */

export function buildRobloxAuthorizeUrl(
  config: Pick<RobloxOAuthConfig, "clientId" | "redirectUri">,
  params: { state: string; codeChallenge: string },
): string {
  const url = new URL(ROBLOX_AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("scope", ROBLOX_OAUTH_SCOPE);
  url.searchParams.set("state", params.state);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

function fetchSignal(): AbortSignal | undefined {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return AbortSignal.timeout(10_000);
  }
  return undefined;
}

export type TokenExchangeResult =
  | { ok: true; accessToken: string }
  | { ok: false; reason: string; status?: number };

export async function exchangeRobloxCode(params: {
  config: RobloxOAuthConfig;
  code: string;
  codeVerifier: string;
  fetchImpl?: typeof fetch;
}): Promise<TokenExchangeResult> {
  const { config, code, codeVerifier } = params;
  const fetchImpl = params.fetchImpl ?? fetch;
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: config.redirectUri,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    code_verifier: codeVerifier,
  });

  let response: Response;
  try {
    response = await fetchImpl(ROBLOX_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: body.toString(),
      signal: fetchSignal(),
    });
  } catch {
    return { ok: false, reason: "network_error" };
  }

  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) {
    const reason =
      typeof payload?.error === "string" ? payload.error.slice(0, 80) : "http_error";
    return { ok: false, reason, status: response.status };
  }
  const accessToken = payload?.access_token;
  if (typeof accessToken !== "string" || !accessToken.trim()) {
    return { ok: false, reason: "missing_access_token" };
  }
  return { ok: true, accessToken };
}

export function normalizeRobloxProfile(raw: unknown): RobloxProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;

  let robloxUserId: string;
  if (typeof data.sub === "string") robloxUserId = data.sub.trim();
  else if (typeof data.sub === "number" && Number.isInteger(data.sub) && data.sub > 0) {
    robloxUserId = String(data.sub);
  } else return null;
  if (!/^\d{1,32}$/.test(robloxUserId) || /^0+$/.test(robloxUserId)) return null;

  const text = (...values: unknown[]): string => {
    for (const value of values) {
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    return "";
  };
  const username = text(data.preferred_username, data.name).slice(0, 64) || `roblox_${robloxUserId}`;
  const displayName =
    text(data.nickname, data.name, data.preferred_username).slice(0, 64) || username;

  const safeHttpsUrl = (value: unknown): string | null => {
    if (typeof value !== "string" || !value.trim()) return null;
    try {
      const url = new URL(value.trim());
      return url.protocol === "https:" ? url.toString() : null;
    } catch {
      return null;
    }
  };

  return {
    robloxUserId,
    username,
    displayName,
    avatarUrl: safeHttpsUrl(data.picture),
    profileUrl: safeHttpsUrl(data.profile),
  };
}

export type UserInfoResult =
  | { ok: true; profile: RobloxProfile }
  | { ok: false; reason: string; status?: number };

export async function fetchRobloxUserInfo(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<UserInfoResult> {
  let response: Response;
  try {
    response = await fetchImpl(ROBLOX_USERINFO_URL, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      signal: fetchSignal(),
    });
  } catch {
    return { ok: false, reason: "network_error" };
  }

  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) {
    const reason =
      typeof payload?.error === "string" ? payload.error.slice(0, 80) : "http_error";
    return { ok: false, reason, status: response.status };
  }
  const profile = normalizeRobloxProfile(payload);
  return profile ? { ok: true, profile } : { ok: false, reason: "invalid_profile" };
}

export function syntheticEmailForRoblox(robloxUserId: string): string {
  return `roblox-${robloxUserId}@${ROBLOX_SYNTHETIC_EMAIL_DOMAIN}`;
}

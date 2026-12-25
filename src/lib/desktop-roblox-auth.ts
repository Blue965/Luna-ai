/**
 * Connexion Roblox depuis Luna Desktop (Tauri).
 *
 * La WebView ne peut pas toujours terminer la 2FA/passkey Roblox : le flux
 * OAuth s'ouvre dans le navigateur système. Le serveur dépose alors un ticket
 * Clerk à usage unique, indexé par l'empreinte SHA-256 du challenge secret
 * généré ici, que l'application récupère par polling (POST même origine).
 */
import { openExternalUrl } from "@/lib/desktop-bridge";

export const DESKTOP_ROBLOX_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const DESKTOP_ROBLOX_POLL_INTERVAL_MS = 2_000;
export const DESKTOP_ROBLOX_POLL_TIMEOUT_MS = 10 * 60 * 1000;

export type DesktopRobloxHandoffResult =
  | { status: "ready"; ticket: string }
  | { status: "cancelled" }
  | { status: "expired" }
  | { status: "error"; message: string };

export function base64UrlEncodeBytes(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Secret aléatoire 256 bits (43 caractères base64url sans padding). */
export function createDesktopAuthChallenge(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64UrlEncodeBytes(bytes);
}

export function buildDesktopRobloxStartUrl(
  challenge: string,
  origin: string = window.location.origin,
): string {
  const url = new URL("/api/auth/roblox/start", origin);
  url.searchParams.set("desktop", challenge);
  return url.toString();
}

export async function startDesktopRobloxAuth(options: {
  origin?: string;
  openUrl?: (url: string) => Promise<void> | void;
} = {}): Promise<string> {
  const challenge = createDesktopAuthChallenge();
  const url = buildDesktopRobloxStartUrl(
    challenge,
    options.origin ?? window.location.origin,
  );
  await (options.openUrl ?? openExternalUrl)(url);
  return challenge;
}

function waitWithSignal(ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve(true);
    }, ms);
    const onAbort = () => {
      cleanup();
      resolve(false);
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export interface PollDesktopHandoffOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  intervalMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<boolean>;
}

/** Interroge le serveur jusqu'à recevoir le ticket Clerk à usage unique. */
export async function waitForDesktopRobloxHandoff(
  challenge: string,
  options: PollDesktopHandoffOptions = {},
): Promise<DesktopRobloxHandoffResult> {
  if (!DESKTOP_ROBLOX_CHALLENGE_PATTERN.test(challenge)) {
    return { status: "error", message: "Challenge de connexion invalide." };
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const interval = options.intervalMs ?? DESKTOP_ROBLOX_POLL_INTERVAL_MS;
  const timeout = options.timeoutMs ?? DESKTOP_ROBLOX_POLL_TIMEOUT_MS;
  const sleep = options.sleep ?? waitWithSignal;
  const startedAt = now();

  for (;;) {
    if (options.signal?.aborted) return { status: "cancelled" };
    try {
      const response = await fetchImpl("/api/auth/roblox/desktop-handoff", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ challenge }),
        signal: options.signal,
      });
      if (response.status === 200) {
        const payload = (await response.json().catch(() => null)) as
          | { ticket?: unknown }
          | null;
        if (typeof payload?.ticket === "string" && payload.ticket) {
          return { status: "ready", ticket: payload.ticket };
        }
        return { status: "error", message: "Réponse de connexion invalide." };
      }
      if (response.status === 400) {
        return {
          status: "error",
          message: "Connexion Roblox invalide. Relance la connexion.",
        };
      }
      if (response.status === 503) {
        return {
          status: "error",
          message:
            "Service de connexion momentanément indisponible. Réessaie dans un instant.",
        };
      }
      // 404 = connexion encore en attente ; 429/5xx = nouvel essai plus tard.
    } catch (error) {
      if (
        options.signal?.aborted ||
        (error instanceof DOMException && error.name === "AbortError")
      ) {
        return { status: "cancelled" };
      }
      // Erreur réseau passagère : on continue jusqu'au délai maximal.
    }

    if (options.signal?.aborted) return { status: "cancelled" };
    if (now() - startedAt >= timeout) return { status: "expired" };
    const keepGoing = await sleep(interval, options.signal);
    if (!keepGoing) return { status: "cancelled" };
  }
}

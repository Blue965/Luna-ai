/**
 * Handoff OAuth Roblox → Luna Desktop.
 *
 * Le navigateur système termine le consentement Roblox puis le serveur dépose
 * un ticket Clerk à usage unique dans `profiles.preferences.desktopHandoff`,
 * indexé par l'empreinte SHA-256 du secret généré par l'application desktop.
 * L'application récupère le ticket par polling et le serveur l'efface
 * atomiquement : un rejeu ou une fuite du challenge ne redonne jamais accès.
 */
import { getSql } from "@/integrations/neon/client.server";
import {
  DESKTOP_AUTH_CHALLENGE_PATTERN,
  ROBLOX_DESKTOP_HANDOFF_TTL_MS,
  hashDesktopChallenge,
  isValidDesktopChallenge,
} from "@/server/roblox-oauth";

interface StoredHandoff {
  hash?: unknown;
  ticket?: unknown;
  expiresAt?: unknown;
}

function parseJsonValue(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function normalizeStoredHandoff(raw: unknown): StoredHandoff | null {
  const value = parseJsonValue(raw);
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as StoredHandoff)
    : null;
}

/** Dépose un ticket (chiffré côté stockage) pour un compte déjà assuré. */
export async function storeDesktopHandoff(
  userId: string,
  desktopHash: string,
  ticket: string,
): Promise<boolean> {
  if (!userId || !DESKTOP_AUTH_CHALLENGE_PATTERN.test(desktopHash) || !ticket) {
    return false;
  }
  const payload = JSON.stringify({
    hash: desktopHash,
    ticket,
    expiresAt: Date.now() + ROBLOX_DESKTOP_HANDOFF_TTL_MS,
  });
  const sql = getSql();
  const rows = await sql`
    UPDATE profiles
    SET preferences = jsonb_set(
          COALESCE(preferences, '{}'::jsonb),
          '{desktopHandoff}',
          ${payload}::jsonb,
          true
        ),
        updated_at = now()
    WHERE id = ${userId}
    RETURNING id
  `;
  return rows.length > 0;
}

/**
 * Consomme le ticket associé au challenge, une seule fois.
 * Renvoie null si aucun handoff ne correspond, s'il est expiré ou déjà lu.
 */
export async function consumeDesktopHandoff(challenge: string): Promise<string | null> {
  if (!isValidDesktopChallenge(challenge)) return null;
  const hash = await hashDesktopChallenge(challenge);
  const sql = getSql();
  const rows = await sql`
    WITH target AS (
      SELECT id, preferences->'desktopHandoff' AS handoff
      FROM profiles
      WHERE preferences->'desktopHandoff'->>'hash' = ${hash}
      FOR UPDATE
    )
    UPDATE profiles p
    SET preferences = COALESCE(p.preferences, '{}'::jsonb) - 'desktopHandoff',
        updated_at = now()
    FROM target
    WHERE p.id = target.id
    RETURNING target.handoff AS handoff
  `;
  if (rows.length === 0) return null;
  const handoff = normalizeStoredHandoff((rows[0] as { handoff?: unknown }).handoff);
  if (!handoff) return null;
  const expiresAt = typeof handoff.expiresAt === "number" ? handoff.expiresAt : 0;
  if (expiresAt <= Date.now()) return null;
  if (handoff.hash !== hash) return null;
  return typeof handoff.ticket === "string" && handoff.ticket ? handoff.ticket : null;
}

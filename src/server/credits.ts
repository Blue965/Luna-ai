/**
 * Quota quotidien de crédits IA — persistant dans profiles.preferences.credits.
 * Les écritures SQL ne touchent que la clé `credits` (jsonb_set) pour ne
 * jamais écraser lunaLearning, builtinModel ou un handoff OAuth concurrent.
 */
import { getSql } from "@/integrations/neon/client.server";
import { sqlDb as supabaseAdmin } from "@/integrations/neon/query-adapter";
import {
  CREDIT_COSTS,
  creditsDayKey,
  creditsStatus,
  normalizeDailyCredits,
  nextCreditsReset,
  type CreditAction,
  type CreditsStatus,
} from "@/lib/credits";
import { readRawPreferences } from "@/server/preferences";

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function readPreferences(userId: string): Promise<Record<string, unknown> | null> {
  try {
    const { data, error } = await supabaseAdmin
      .from("profiles")
      .select("preferences")
      .eq("id", userId)
      .maybeSingle();
    if (error || !data) return null;
    const row = data as { preferences?: unknown };
    if (row.preferences === null || row.preferences === undefined) return {};
    return readRawPreferences(row.preferences);
  } catch {
    return null;
  }
}

export async function getCredits(userId: string, fallback?: unknown): Promise<CreditsStatus> {
  const stored = await readPreferences(userId);
  const raw = stored ?? readRawPreferences(fallback);
  return creditsStatus(raw.credits);
}

export type ConsumeCreditsResult =
  | { ok: true; credits: CreditsStatus; cost: number }
  | {
      ok: false;
      credits: CreditsStatus;
      cost: number;
      retryAfterSeconds: number;
    };

/**
 * Débite le coût de l'action si le quota du jour le permet. L'incrément est
 * atomique en base ; si la base est indisponible, on retombe sur les
 * préférences chargées par la session sans bloquer l'action autorisée.
 */
export async function consumeCredits(
  userId: string,
  action: CreditAction,
  fallbackPreferences?: unknown,
): Promise<ConsumeCreditsResult> {
  const cost = CREDIT_COSTS[action];
  const now = new Date();
  const date = creditsDayKey(now);
  const stored = await readPreferences(userId);
  const raw = stored ?? readRawPreferences(fallbackPreferences);
  const current = normalizeDailyCredits(raw.credits, now);
  const limit = current.limit;
  const baseStatus = creditsStatus(current, now);

  if (current.used + cost > limit) {
    const resetsAt = nextCreditsReset(now);
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((new Date(resetsAt).getTime() - now.getTime()) / 1000),
    );
    return { ok: false, credits: baseStatus, cost, retryAfterSeconds };
  }

  try {
    const sql = getSql();
    const rows = await sql`
      UPDATE profiles
      SET preferences = jsonb_set(
            CASE
              WHEN preferences->'credits'->>'date' = ${date} THEN COALESCE(preferences, '{}'::jsonb)
              ELSE jsonb_set(
                COALESCE(preferences, '{}'::jsonb),
                '{credits}',
                jsonb_build_object('date', ${date}, 'used', 0, 'limit', ${limit}::int),
                true
              )
            END,
            '{credits}',
            jsonb_build_object(
              'date', ${date},
              'used',
                (CASE
                  WHEN preferences->'credits'->>'date' = ${date}
                   AND (preferences->'credits'->>'used') ~ '^[0-9]{1,9}$'
                  THEN (preferences->'credits'->>'used')::int
                  ELSE 0
                END) + ${cost}::int,
              'limit', ${limit}::int
            ),
            true
          ),
          updated_at = now()
      WHERE id = ${userId}
        AND (CASE
              WHEN preferences->'credits'->>'date' = ${date}
               AND (preferences->'credits'->>'used') ~ '^[0-9]{1,9}$'
              THEN (preferences->'credits'->>'used')::int
              ELSE 0
            END) + ${cost}::int <= ${limit}::int
      RETURNING preferences->'credits' AS credits
    `;
    if (rows.length > 0) {
      const next = normalizeDailyCredits(
        parseJsonObject((rows[0] as { credits?: unknown }).credits),
        now,
      );
      return { ok: true, credits: creditsStatus(next, now), cost };
    }
    // Aucune ligne mise à jour : quota dépassé concurremment ou profil absent.
    const latest = await readPreferences(userId);
    if (latest && latest !== null && stored !== null) {
      const latestCredits = creditsStatus(latest.credits, now);
      const resetsAt = nextCreditsReset(now);
      return {
        ok: false,
        credits: latestCredits,
        cost,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((new Date(resetsAt).getTime() - now.getTime()) / 1000),
        ),
      };
    }
    if (stored === null) {
      // Pas de ligne/profil lisible : on laisse passer sans persistance.
      return {
        ok: true,
        cost,
        credits: creditsStatus(
          { date, used: current.used + cost, limit },
          now,
        ),
      };
    }
    return {
      ok: false,
      credits: baseStatus,
      cost,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((new Date(nextCreditsReset(now)).getTime() - now.getTime()) / 1000),
      ),
    };
  } catch {
    // Base momentanément indisponible : on débite en mémoire de session.
    if (stored !== null) {
      const next = { date, used: current.used + cost, limit };
      try {
        await supabaseAdmin
          .from("profiles")
          .update({
            preferences: { ...raw, credits: next } as never,
            updated_at: now.toISOString(),
          })
          .eq("id", userId);
      } catch {
        /* best-effort */
      }
      return { ok: true, cost, credits: creditsStatus(next, now) };
    }
    return { ok: true, cost, credits: baseStatus };
  }
}

export function quotaResponse(
  credit: Extract<ConsumeCreditsResult, { ok: false }>,
): Response {
  const response = Response.json(
    {
      error:
        `Limite quotidienne atteinte (${credit.credits.limit.toLocaleString("fr-FR")} crédits). ` +
        "Nouveau quota à minuit (heure de Paris).",
      code: "CREDITS_EXHAUSTED",
      credits: credit.credits,
      retryAfterSeconds: credit.retryAfterSeconds,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(credit.retryAfterSeconds),
        "Cache-Control": "private, no-store",
      },
    },
  );
  return withCreditHeaders(response, credit.credits);
}

/** Rembourse une action dont l'appel IA a échoué avant de produire un résultat. */
export async function refundCredits(
  userId: string,
  action: CreditAction,
): Promise<void> {
  const cost = CREDIT_COSTS[action];
  const now = new Date();
  const date = creditsDayKey(now);
  const stored = await readPreferences(userId);
  if (stored === null) return;
  const current = normalizeDailyCredits(stored.credits, now);
  if (current.used <= 0) return;

  try {
    const sql = getSql();
    const rows = await sql`
      UPDATE profiles
      SET preferences = jsonb_set(
            COALESCE(preferences, '{}'::jsonb),
            '{credits}',
            jsonb_build_object(
              'date', ${date},
              'used', GREATEST(0, ${current.used}::int - ${cost}::int),
              'limit', ${current.limit}::int
            ),
            true
          ),
          updated_at = now()
      WHERE id = ${userId}
        AND preferences->'credits'->>'date' = ${date}
        AND (preferences->'credits'->>'used') ~ '^[0-9]{1,9}$'
      RETURNING preferences->'credits' AS credits
    `;
    if (rows.length > 0) return;
  } catch {
    /* on tente le repli ci-dessous */
  }

  const next = {
    date,
    used: Math.max(0, current.used - cost),
    limit: current.limit,
  };
  try {
    await supabaseAdmin
      .from("profiles")
      .update({
        preferences: { ...stored, credits: next } as never,
        updated_at: now.toISOString(),
      })
      .eq("id", userId);
  } catch {
    /* Le remboursement est best-effort. */
  }
}

export function withCreditHeaders(response: Response, credits: CreditsStatus): Response {
  response.headers.set("X-Luna-Credits-Used", String(credits.used));
  response.headers.set("X-Luna-Credits-Limit", String(credits.limit));
  response.headers.set("X-Luna-Credits-Remaining", String(credits.remaining));
  response.headers.set("X-Luna-Credits-Date", credits.date);
  response.headers.set("X-Luna-Credits-Resets", credits.resetsAt);
  return response;
}

/** Statut exposé par GET /api/credits. */
export function creditsPayload(status: CreditsStatus) {
  return {
    ...status,
    day: creditsDayKey(),
  };
}

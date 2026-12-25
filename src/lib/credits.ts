/**
 * Crédits quotidiens Luna — constantes partagées client/serveur.
 * Chaque action IA consomme un coût fixe ; le solde est réinitialisé chaque
 * jour (fuseau Europe/Paris) et persisté dans `profiles.preferences.credits`.
 */

export const DAILY_CREDIT_LIMIT = 20_000;

/** Coût en crédits de chaque action IA (affiché dans l'interface). */
export const CREDIT_COSTS = {
  mission: 100,
  mission_plan: 250,
  generation: 150,
  diagnosis: 150,
  creation: 300,
  gameplay: 50,
} as const;

export type CreditAction = keyof typeof CREDIT_COSTS;

export const CREDIT_ACTION_LABELS: Record<CreditAction, string> = {
  mission: "Message au chat Luna",
  mission_plan: "Exécution d'un plan",
  generation: "Génération de script (Atelier)",
  diagnosis: "Analyse de bug (Clinique)",
  creation: "Création visuelle",
  gameplay: "Conseil gameplay",
};

export interface DailyCredits {
  /** Jour Europe/Paris au format YYYY-MM-DD. */
  date: string;
  used: number;
  limit: number;
}

export interface CreditsStatus extends DailyCredits {
  remaining: number;
  /** Prochaine réinitialisation (minuit Europe/Paris), ISO 8601. */
  resetsAt: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function parisParts(date: Date): Record<string, string> {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  return parts;
}

export function creditsDayKey(date: Date = new Date()): string {
  const p = parisParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Décalage horaire de Paris à cet instant (gère été/hiver). */
function parisOffsetMs(date: Date): number {
  const p = parisParts(date);
  const wallClock = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
  return wallClock - Math.floor(date.getTime() / 1000) * 1000;
}

/** Instant ISO du prochain minuit à Paris. */
export function nextCreditsReset(date: Date = new Date()): string {
  const offset = parisOffsetMs(date);
  const wallNow = date.getTime() + offset;
  const nextWallMidnight = (Math.floor(wallNow / DAY_MS) + 1) * DAY_MS;
  // Ré-estime le décalage à l'instant cible pour rester juste autour des changements d'heure.
  const guess = nextWallMidnight - offset;
  const refinedOffset = parisOffsetMs(new Date(guess));
  return new Date(nextWallMidnight - refinedOffset).toISOString();
}

export function normalizeDailyCredits(
  raw: unknown,
  now: Date = new Date(),
): DailyCredits {
  const date = creditsDayKey(now);
  const obj =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!obj || obj.date !== date) {
    return { date, used: 0, limit: DAILY_CREDIT_LIMIT };
  }
  const rawUsed = typeof obj.used === "number" && Number.isFinite(obj.used)
    ? Math.floor(obj.used)
    : 0;
  const used = Math.min(Math.max(0, rawUsed), DAILY_CREDIT_LIMIT);
  return { date, used, limit: DAILY_CREDIT_LIMIT };
}

export function creditsStatus(
  raw: unknown,
  now: Date = new Date(),
): CreditsStatus {
  const credits = normalizeDailyCredits(raw, now);
  return {
    ...credits,
    remaining: Math.max(0, credits.limit - credits.used),
    resetsAt: nextCreditsReset(now),
  };
}

export function formatCreditNumber(value: number): string {
  return new Intl.NumberFormat("fr-FR").format(Math.max(0, Math.round(value)));
}

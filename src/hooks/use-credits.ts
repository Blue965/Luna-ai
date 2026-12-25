import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import {
  creditsStatus,
  nextCreditsReset,
  type CreditsStatus,
} from "@/lib/credits";
import { useLunaStore } from "@/hooks/use-luna-store";

interface CreditsEndpointPayload extends CreditsStatus {
  day?: string;
}

/**
 * Solde quotidien de crédits IA : lit /api/credits, se resynchronise au focus
 * et absorbe les en-têtes X-Luna-Credits-* renvoyés par chaque appel IA.
 */
export function useDailyCredits() {
  const userId = useLunaStore((s) => s.user?.id ?? null);
  const setUser = useLunaStore((s) => s.setUser);
  const fallback = useLunaStore((s) => s.user?.preferences.credits);
  const [status, setStatus] = useState<CreditsStatus | null>(null);
  const statusRef = useRef<CreditsStatus | null>(null);

  useEffect(() => {
    setStatus(null);
    statusRef.current = null;
  }, [userId]);

  const apply = useCallback(
    (next: CreditsStatus) => {
      statusRef.current = next;
      setStatus(next);
      const current = useLunaStore.getState().user;
      if (!current) return;
      setUser({
        ...current,
        preferences: {
          ...current.preferences,
          credits: { date: next.date, used: next.used, limit: next.limit },
        },
      });
    },
    [setUser],
  );

  const applyFromResponse = useCallback(
    (response: Response) => {
      const headers = response.headers;
      const rawUsed = headers.get("X-Luna-Credits-Used");
      const rawLimit = headers.get("X-Luna-Credits-Limit");
      const rawRemaining = headers.get("X-Luna-Credits-Remaining");
      const date = headers.get("X-Luna-Credits-Date");
      if (!date || rawUsed === null || rawLimit === null) return;
      const used = Number(rawUsed);
      const limit = Number(rawLimit);
      if (!Number.isFinite(used) || !Number.isFinite(limit)) return;
      const remainingRaw = rawRemaining === null ? NaN : Number(rawRemaining);
      const resetsHeader = headers.get("X-Luna-Credits-Resets");
      const resetsAt =
        resetsHeader && !Number.isNaN(Date.parse(resetsHeader))
          ? resetsHeader
          : (statusRef.current?.resetsAt ?? nextCreditsReset());
      apply({
        date,
        used,
        limit,
        remaining: Number.isFinite(remainingRaw)
          ? Math.max(0, remainingRaw)
          : Math.max(0, limit - used),
        resetsAt,
      });
    },
    [apply],
  );

  const refresh = useCallback(async () => {
    try {
      const response = await apiFetch("/api/credits");
      if (!response.ok) return;
      const payload = (await response.json().catch(() => null)) as
        | Partial<CreditsEndpointPayload>
        | null;
      if (
        !payload ||
        typeof payload.date !== "string" ||
        typeof payload.used !== "number" ||
        typeof payload.limit !== "number"
      ) {
        return;
      }
      const remaining =
        typeof payload.remaining === "number"
          ? payload.remaining
          : Math.max(0, payload.limit - payload.used);
      apply({
        date: payload.date,
        used: payload.used,
        limit: payload.limit,
        remaining: Math.max(0, remaining),
        resetsAt:
          typeof payload.resetsAt === "string"
            ? payload.resetsAt
            : nextCreditsReset(),
      });
    } catch {
      /* silencieux : le solde local reste affiché */
    }
  }, [apply]);

  useEffect(() => {
    if (!userId) return;
    void refresh();
    const timer = setInterval(() => void refresh(), 60_000);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh, userId]);

  const credits: CreditsStatus = status ?? creditsStatus(fallback);
  return { credits, refresh, apply, applyFromResponse };
}

import { describe, expect, it } from "vitest";
import {
  CREDIT_COSTS,
  DAILY_CREDIT_LIMIT,
  creditsDayKey,
  creditsStatus,
  formatCreditNumber,
  nextCreditsReset,
  normalizeDailyCredits,
} from "@/lib/credits";
import {
  mergePreferences,
  parsePreferences,
  readRawPreferences,
} from "@/server/preferences";
import { quotaResponse, withCreditHeaders } from "@/server/credits";

describe("daily credits helpers", () => {
  it("uses the Europe/Paris day boundary (winter and summer)", () => {
    expect(creditsDayKey(new Date("2026-01-15T22:30:00.000Z"))).toBe("2026-01-15");
    expect(creditsDayKey(new Date("2026-01-15T23:30:00.000Z"))).toBe("2026-01-16");
    expect(creditsDayKey(new Date("2026-07-15T21:30:00.000Z"))).toBe("2026-07-15");
    expect(creditsDayKey(new Date("2026-07-15T22:30:00.000Z"))).toBe("2026-07-16");
  });

  it("computes the next midnight reset in Paris time", () => {
    expect(nextCreditsReset(new Date("2026-01-15T22:30:00.000Z"))).toBe(
      "2026-01-15T23:00:00.000Z",
    );
    expect(nextCreditsReset(new Date("2026-07-15T21:00:00.000Z"))).toBe(
      "2026-07-15T22:00:00.000Z",
    );
  });

  it("normalizes stored credits and clamps invalid values", () => {
    const now = new Date("2026-01-15T12:00:00.000Z");
    expect(normalizeDailyCredits(undefined, now)).toEqual({
      date: "2026-01-15",
      used: 0,
      limit: DAILY_CREDIT_LIMIT,
    });
    expect(
      normalizeDailyCredits({ date: "2026-01-14", used: 9000, limit: 1 }, now),
    ).toEqual({ date: "2026-01-15", used: 0, limit: DAILY_CREDIT_LIMIT });
    expect(
      normalizeDailyCredits({ date: "2026-01-15", used: 1234.9, limit: 20000 }, now),
    ).toEqual({ date: "2026-01-15", used: 1234, limit: DAILY_CREDIT_LIMIT });
    expect(
      normalizeDailyCredits({ date: "2026-01-15", used: 99999, limit: 20000 }, now),
    ).toEqual({ date: "2026-01-15", used: DAILY_CREDIT_LIMIT, limit: DAILY_CREDIT_LIMIT });
    expect(
      normalizeDailyCredits({ date: "2026-01-15", used: -50, limit: 20000 }, now),
    ).toEqual({ date: "2026-01-15", used: 0, limit: DAILY_CREDIT_LIMIT });
    expect(
      normalizeDailyCredits({ date: "2026-01-15", used: "oups", limit: 99999 }, now),
    ).toEqual({ date: "2026-01-15", used: 0, limit: DAILY_CREDIT_LIMIT });
  });

  it("exposes remaining credits and reset date", () => {
    const now = new Date("2026-01-15T12:00:00.000Z");
    const status = creditsStatus({ date: "2026-01-15", used: 17500, limit: 20000 }, now);
    expect(status.remaining).toBe(2500);
    expect(status.resetsAt).toBe("2026-01-15T23:00:00.000Z");
    expect(CREDIT_COSTS.mission).toBe(100);
    expect(formatCreditNumber(20000)).toMatch(/20\s?000/);
  });
});

describe("credits responses", () => {
  it("returns a 429 with Retry-After and credit headers when exhausted", () => {
    const credits = creditsStatus(
      { date: "2026-01-15", used: 20000, limit: 20000 },
      new Date("2026-01-15T12:00:00.000Z"),
    );
    const response = quotaResponse({
      ok: false,
      credits,
      cost: CREDIT_COSTS.mission,
      retryAfterSeconds: 3600,
    });
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("3600");
    expect(response.headers.get("X-Luna-Credits-Used")).toBe("20000");
    expect(response.headers.get("X-Luna-Credits-Limit")).toBe("20000");
    expect(response.headers.get("X-Luna-Credits-Remaining")).toBe("0");
    expect(response.headers.get("X-Luna-Credits-Date")).toBe("2026-01-15");
    expect(response.headers.get("X-Luna-Credits-Resets")).toBe(
      "2026-01-15T23:00:00.000Z",
    );
    expect(response.headers.get("Cache-Control")).toContain("no-store");
  });

  it("adds credit headers to any existing response", () => {
    const credits = creditsStatus(
      { date: "2026-01-15", used: 100, limit: 20000 },
      new Date("2026-01-15T12:00:00.000Z"),
    );
    const response = withCreditHeaders(Response.json({ ok: true }), credits);
    expect(response.headers.get("X-Luna-Credits-Remaining")).toBe("19900");
  });
});

describe("preferences preservation", () => {
  it("merges patches without losing credits, learning or reserved desktop fields", () => {
    const today = creditsDayKey(new Date());
    const raw = {
      defaultLevel: "debutant",
      lunaLearning: { lessons: [], useful: 2, notUseful: 1 },
      credits: { date: today, used: 1200, limit: 20000 },
      desktopHandoff: {
        hash: "x".repeat(43),
        ticket: "secret-ticket",
        expiresAt: 123,
      },
      futureField: { keep: true },
    };
    const merged = mergePreferences(raw, { defaultLevel: "avance" });
    expect(merged.defaultLevel).toBe("avance");
    expect(merged.credits).toEqual(raw.credits);
    expect(merged.desktopHandoff).toEqual(raw.desktopHandoff);
    expect(merged.futureField).toEqual({ keep: true });
    expect(merged.lunaLearning).toEqual(raw.lunaLearning);

    const parsed = parsePreferences(merged);
    expect(parsed.defaultLevel).toBe("avance");
    expect(parsed.credits).toMatchObject({ used: 1200, limit: 20000 });
    expect(parsed.lunaLearning).toEqual(raw.lunaLearning);
    expect("desktopHandoff" in parsed).toBe(false);
    expect("futureField" in parsed).toBe(false);
    expect(readRawPreferences(JSON.stringify(raw))).toEqual(raw);
    expect(readRawPreferences("not json")).toEqual({});
  });
});

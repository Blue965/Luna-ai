import { describe, expect, it, vi } from "vitest";
import {
  DESKTOP_ROBLOX_CHALLENGE_PATTERN,
  buildDesktopRobloxStartUrl,
  createDesktopAuthChallenge,
  startDesktopRobloxAuth,
  waitForDesktopRobloxHandoff,
} from "@/lib/desktop-roblox-auth";

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("desktop Roblox auth challenge", () => {
  it("generates a 256-bit base64url challenge", () => {
    const first = createDesktopAuthChallenge();
    const second = createDesktopAuthChallenge();
    expect(first).toMatch(DESKTOP_ROBLOX_CHALLENGE_PATTERN);
    expect(second).toMatch(DESKTOP_ROBLOX_CHALLENGE_PATTERN);
    expect(first).not.toBe(second);
  });

  it("builds the start URL with the challenge and opens it", async () => {
    const challenge = "G".repeat(43);
    expect(buildDesktopRobloxStartUrl(challenge, "https://luna.test")).toBe(
      `https://luna.test/api/auth/roblox/start?desktop=${challenge}`,
    );
    const openUrl = vi.fn();
    const returned = await startDesktopRobloxAuth({
      origin: "https://luna.test",
      openUrl,
    });
    expect(openUrl).toHaveBeenCalledWith(
      `https://luna.test/api/auth/roblox/start?desktop=${returned}`,
    );
    expect(returned).toMatch(DESKTOP_ROBLOX_CHALLENGE_PATTERN);
  });
});

describe("desktop Roblox handoff polling", () => {
  it("rejects a malformed challenge without calling the server", async () => {
    const fetchImpl = vi.fn();
    const result = await waitForDesktopRobloxHandoff("short", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.status).toBe("error");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("polls through PENDING responses and returns the ticket once ready", async () => {
    const challenge = "H".repeat(43);
    let clock = 0;
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ code: "PENDING" }, 404))
      .mockResolvedValueOnce(jsonResponse({ code: "PENDING" }, 404))
      .mockResolvedValueOnce(jsonResponse({ ticket: "ticket-ready" }, 200));
    const result = await waitForDesktopRobloxHandoff(challenge, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => clock,
      sleep: async () => {
        clock += 1000;
        return true;
      },
      timeoutMs: 10_000,
      intervalMs: 50,
    });
    expect(result).toEqual({ status: "ready", ticket: "ticket-ready" });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/auth/roblox/desktop-handoff");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    expect(String(init.body)).toContain(challenge);
  });

  it("times out as expired and supports cancellation via signal", async () => {
    const challenge = "I".repeat(43);
    let clock = 0;
    const fetchImpl = vi.fn(async () => jsonResponse({ code: "PENDING" }, 404));
    const expired = await waitForDesktopRobloxHandoff(challenge, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => clock,
      sleep: async () => {
        clock += 1000;
        return true;
      },
      timeoutMs: 2500,
      intervalMs: 50,
    });
    expect(expired).toEqual({ status: "expired" });

    const controller = new AbortController();
    controller.abort();
    const cancelled = await waitForDesktopRobloxHandoff(challenge, {
      signal: controller.signal,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => 0,
    });
    expect(cancelled).toEqual({ status: "cancelled" });
  });

  it("surfaces unavailable service and retries transient network failures", async () => {
    const challenge = "J".repeat(43);
    const unavailable = await waitForDesktopRobloxHandoff(challenge, {
      fetchImpl: vi.fn(async () =>
        jsonResponse({ code: "HANDOFF_UNAVAILABLE" }, 503),
      ) as unknown as typeof fetch,
    });
    expect(unavailable.status).toBe("error");
    if (unavailable.status === "error") {
      expect(unavailable.message).toContain("indisponible");
    }

    let clock = 0;
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(jsonResponse({ ticket: "ticket-after-retry" }, 200));
    const recovered = await waitForDesktopRobloxHandoff(challenge, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => clock,
      sleep: async () => {
        clock += 1000;
        return true;
      },
    });
    expect(recovered).toEqual({ status: "ready", ticket: "ticket-after-retry" });
  });
});

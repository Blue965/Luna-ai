import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const clerkMocks = vi.hoisted(() => ({
  getUserList: vi.fn(),
  updateUserMetadata: vi.fn(),
  createUser: vi.fn(),
  createSignInToken: vi.fn(),
}));

vi.mock("@clerk/tanstack-react-start/server", () => ({
  clerkClient: () => ({
    users: {
      getUserList: clerkMocks.getUserList,
      updateUserMetadata: clerkMocks.updateUserMetadata,
      createUser: clerkMocks.createUser,
    },
    signInTokens: { createSignInToken: clerkMocks.createSignInToken },
  }),
}));

import {
  buildRobloxAuthorizeUrl,
  createCodeChallenge,
  createPkcePair,
  encodeOAuthStateCookie,
  exchangeRobloxCode,
  fetchRobloxUserInfo,
  getRobloxOAuthConfig,
  isRobloxOAuthConfigured,
  normalizeRobloxProfile,
  parseCookieHeader,
  serializeCookie,
  syntheticEmailForRoblox,
  validateOAuthStateCookie,
  ROBLOX_OAUTH_SCOPE,
  ROBLOX_OAUTH_STATE_COOKIE,
  ROBLOX_OAUTH_TICKET_COOKIE,
  ROBLOX_OAUTH_TICKET_TTL_SECONDS,
} from "@/server/roblox-oauth";
import { robloxOAuthCallback, robloxOAuthStart, robloxOAuthTicket } from "@/server/roblox-auth";

const ENV = {
  ROBLOX_OAUTH_CLIENT_ID: "client-123",
  ROBLOX_OAUTH_CLIENT_SECRET: "secret-456",
};

const STATE_COOKIE = "luna_roblox_oauth";
const TICKET_COOKIE = "luna_roblox_ticket";

function withEnv(env: Record<string, string | undefined>) {
  const previous: Record<string, string | undefined> = {};
  for (const key of Object.keys(env)) {
    previous[key] = process.env[key];
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }
  return () => {
    for (const key of Object.keys(env)) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  };
}

function cookiePair(setCookie: string): [string, string] {
  const [pair] = setCookie.split(";");
  const index = pair.indexOf("=");
  return [pair.slice(0, index), pair.slice(index + 1)];
}

describe("roblox-oauth config", () => {
  it("requires client id, secret and a valid redirect URI when provided", () => {
    expect(isRobloxOAuthConfigured({})).toBe(false);
    expect(isRobloxOAuthConfigured({ ROBLOX_OAUTH_CLIENT_ID: "a" })).toBe(false);
    expect(isRobloxOAuthConfigured({ ...ENV })).toBe(true);
    expect(isRobloxOAuthConfigured({ ...ENV, ROBLOX_OAUTH_REDIRECT_URI: "https://luna.test/api/auth/roblox/callback" })).toBe(true);
    expect(isRobloxOAuthConfigured({ ...ENV, ROBLOX_OAUTH_REDIRECT_URI: "javascript:alert(1)" })).toBe(false);
    expect(isRobloxOAuthConfigured({ ROBLOX_OAUTH_CLIENT_ID: "a", ROBLOX_OAUTH_CLIENT_SECRET: "b", ROBLOX_OAUTH_REDIRECT_URI: "not a url" })).toBe(false);
  });

  it("derives the redirect URI from the public request origin", () => {
    const config = getRobloxOAuthConfig(
      new Request("http://internal.local/api/auth/roblox/start", {
        headers: { "x-forwarded-proto": "https", "x-forwarded-host": "luna-studio-ai.vercel.app" },
      }),
      ENV,
    );
    expect(config).toEqual({
      clientId: "client-123",
      clientSecret: "secret-456",
      redirectUri: "https://luna-studio-ai.vercel.app/api/auth/roblox/callback",
    });
  });

  it("prefers the configured redirect URI and rejects unsafe ones", () => {
    const request = new Request("https://luna.test/api/auth/roblox/start");
    expect(
      getRobloxOAuthConfig(request, { ...ENV, ROBLOX_OAUTH_REDIRECT_URI: "https://luna.test/custom/cb" })?.redirectUri,
    ).toBe("https://luna.test/custom/cb");
    expect(
      getRobloxOAuthConfig(request, { ...ENV, ROBLOX_OAUTH_REDIRECT_URI: "https://user:pass@luna.test/cb" }),
    ).toBeNull();
  });
});

describe("PKCE and state", () => {
  it("generates an RFC 7636 compliant verifier and S256 challenge", async () => {
    const { verifier, challenge } = await createPkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).toBe(await createCodeChallenge(verifier));
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("matches the RFC 7636 test vector", async () => {
    // RFC 7636 appendix B.
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    expect(await createCodeChallenge(verifier)).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("validates a state cookie, rejects mismatch, expiry and tampering", () => {
    const now = 1_700_000_000_000;
    const cookie = encodeOAuthStateCookie("state-abc", "v".repeat(43), now);
    expect(validateOAuthStateCookie(cookie, "state-abc", now + 1000)).toEqual({
      ok: true,
      codeVerifier: "v".repeat(43),
      state: "state-abc",
    });
    expect(validateOAuthStateCookie(cookie, "state-other", now)).toEqual({ ok: false, reason: "state_mismatch" });
    expect(validateOAuthStateCookie(cookie, "state-abc", now + 11 * 60 * 1000)).toEqual({ ok: false, reason: "expired" });
    expect(validateOAuthStateCookie(cookie, "state-abc", now - 60_000)).toEqual({ ok: false, reason: "expired" });
    expect(validateOAuthStateCookie(null, "state-abc", now)).toEqual({ ok: false, reason: "missing" });
    expect(validateOAuthStateCookie("not-base64!", "state-abc", now)).toEqual({ ok: false, reason: "invalid" });
    expect(validateOAuthStateCookie(encodeOAuthStateCookie("", "short", now), "", now)).toEqual({ ok: false, reason: "invalid" });
  });

  it("builds the Roblox authorization URL with S256 and openid profile scopes", () => {
    const url = new URL(
      buildRobloxAuthorizeUrl(
        { clientId: "client-123", redirectUri: "https://luna.test/api/auth/roblox/callback" },
        { state: "st", codeChallenge: "ch" },
      ),
    );
    expect(url.origin + url.pathname).toBe("https://apis.roblox.com/oauth/v1/authorize");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe("client-123");
    expect(url.searchParams.get("redirect_uri")).toBe("https://luna.test/api/auth/roblox/callback");
    expect(url.searchParams.get("scope")).toBe(ROBLOX_OAUTH_SCOPE);
    expect(url.searchParams.get("state")).toBe("st");
    expect(url.searchParams.get("code_challenge")).toBe("ch");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  });
});

describe("Roblox token and profile exchange", () => {
  it("exchanges the authorization code with client_secret_post and code_verifier", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ access_token: "tok-1", token_type: "Bearer" }), { status: 200 }),
    );
    const result = await exchangeRobloxCode({
      config: { clientId: "client-123", clientSecret: "secret-456", redirectUri: "https://luna.test/cb" },
      code: "auth-code",
      codeVerifier: "verifier",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(result).toEqual({ ok: true, accessToken: "tok-1" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://apis.roblox.com/oauth/v1/token");
    expect(init.method).toBe("POST");
    const body = new URLSearchParams(String(init.body));
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("code")).toBe("auth-code");
    expect(body.get("redirect_uri")).toBe("https://luna.test/cb");
    expect(body.get("client_id")).toBe("client-123");
    expect(body.get("client_secret")).toBe("secret-456");
    expect(body.get("code_verifier")).toBe("verifier");
  });

  it("reports token endpoint errors and network failures", async () => {
    const errorFetch = vi.fn(async () =>
      new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }),
    );
    await expect(
      exchangeRobloxCode({
        config: { clientId: "c", clientSecret: "s", redirectUri: "https://luna.test/cb" },
        code: "x",
        codeVerifier: "v",
        fetchImpl: errorFetch as unknown as typeof fetch,
      }),
    ).resolves.toEqual({ ok: false, reason: "invalid_grant", status: 400 });

    const networkFetch = vi.fn(async () => {
      throw new Error("offline");
    });
    await expect(
      exchangeRobloxCode({
        config: { clientId: "c", clientSecret: "s", redirectUri: "https://luna.test/cb" },
        code: "x",
        codeVerifier: "v",
        fetchImpl: networkFetch as unknown as typeof fetch,
      }),
    ).resolves.toEqual({ ok: false, reason: "network_error" });
  });

  it("normalizes Roblox userinfo safely", () => {
    expect(
      normalizeRobloxProfile({
        sub: "123456",
        name: "Builder",
        nickname: "Builder Pro",
        preferred_username: "builder_pro",
        picture: "https://tr.rbxcdn.com/avatar.png",
        profile: "https://www.roblox.com/users/123456/profile",
      }),
    ).toEqual({
      robloxUserId: "123456",
      username: "builder_pro",
      displayName: "Builder Pro",
      avatarUrl: "https://tr.rbxcdn.com/avatar.png",
      profileUrl: "https://www.roblox.com/users/123456/profile",
    });
    expect(normalizeRobloxProfile({ sub: "123", picture: "http://insecure.test/a.png", profile: "javascript:alert(1)" })).toEqual({
      robloxUserId: "123",
      username: "roblox_123",
      displayName: "roblox_123",
      avatarUrl: null,
      profileUrl: null,
    });
    expect(normalizeRobloxProfile({ sub: "abc" })).toBeNull();
    expect(normalizeRobloxProfile({ sub: "0000" })).toBeNull();
    expect(normalizeRobloxProfile(null)).toBeNull();
  });

  it("fetches userinfo with a bearer token", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ sub: "42", preferred_username: "neo", name: "Neo" }), { status: 200 }),
    );
    const result = await fetchRobloxUserInfo("tok", fetchMock as unknown as typeof fetch);
    expect(result).toEqual({
      ok: true,
      profile: {
        robloxUserId: "42",
        username: "neo",
        displayName: "Neo",
        avatarUrl: null,
        profileUrl: null,
      },
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://apis.roblox.com/oauth/v1/userinfo");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
  });

  it("builds a deterministic synthetic email per Roblox id", () => {
    expect(syntheticEmailForRoblox("123456")).toBe("roblox-123456@luna-studio-ai.vercel.app");
    expect(syntheticEmailForRoblox("123456")).not.toBe(syntheticEmailForRoblox("654321"));
  });
});

describe("cookies", () => {
  it("serializes secure HttpOnly cookies and parses request headers", () => {
    const cookie = serializeCookie("name", "value", { maxAge: 60, path: "/api/x", secure: true });
    expect(cookie).toContain("name=value");
    expect(cookie).toContain("Path=/api/x");
    expect(cookie).toContain("Max-Age=60");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");

    const cleared = serializeCookie("name", "", { maxAge: 0, path: "/api/x", secure: false });
    expect(cleared).toContain("Max-Age=0");
    expect(cleared).toContain("Expires=Thu, 01 Jan 1970 00:00:00 GMT");

    expect(parseCookieHeader("a=1; b=two%20words; a=ignored; broken")).toEqual({ a: "1", b: "two words" });
  });
});

describe("Roblox OAuth routes", () => {
  let restoreEnv: () => void;

  beforeEach(() => {
    restoreEnv = withEnv(ENV);
    clerkMocks.getUserList.mockReset();
    clerkMocks.updateUserMetadata.mockReset();
    clerkMocks.createUser.mockReset();
    clerkMocks.createSignInToken.mockReset();
  });

  afterEach(() => {
    restoreEnv();
    vi.unstubAllGlobals();
  });

  it("start redirects to Roblox with a state cookie and PKCE challenge", async () => {
    const response = await robloxOAuthStart(new Request("https://luna.test/api/auth/roblox/start"));
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location")!);
    expect(location.origin + location.pathname).toBe("https://apis.roblox.com/oauth/v1/authorize");
    expect(location.searchParams.get("redirect_uri")).toBe("https://luna.test/api/auth/roblox/callback");
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${STATE_COOKIE}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("Path=/api/auth/roblox");
    const [name, value] = cookiePair(setCookie);
    expect(name).toBe(STATE_COOKIE);
    expect(validateOAuthStateCookie(value, location.searchParams.get("state")!)).toMatchObject({ ok: true });
  });

  it("start fails cleanly when OAuth is not configured", async () => {
    restoreEnv();
    restoreEnv = withEnv({ ROBLOX_OAUTH_CLIENT_ID: undefined, ROBLOX_OAUTH_CLIENT_SECRET: undefined });
    const response = await robloxOAuthStart(new Request("https://luna.test/api/auth/roblox/start"));
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://luna.test/auth/roblox/complete?error=not_configured");
  });

  it("callback rejects a missing or mismatched state without calling Roblox", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const badState = await robloxOAuthCallback(
      new Request("https://luna.test/api/auth/roblox/callback?code=abc&state=wrong", {
        headers: { cookie: `${STATE_COOKIE}=${encodeOAuthStateCookie("expected", "v".repeat(43))}` },
      }),
    );
    expect(badState.headers.get("location")).toBe("https://luna.test/auth/roblox/complete?error=invalid_state");
    expect(fetchMock).not.toHaveBeenCalled();

    const denied = await robloxOAuthCallback(
      new Request("https://luna.test/api/auth/roblox/callback?error=access_denied", {
        headers: { cookie: `${STATE_COOKIE}=${encodeOAuthStateCookie("expected", "v".repeat(43))}` },
      }),
    );
    expect(denied.headers.get("location")).toBe("https://luna.test/auth/roblox/complete?error=denied");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("callback links an existing Clerk user and sets a one-time ticket cookie", async () => {
    const state = "state-ok";
    const cookie = encodeOAuthStateCookie(state, "v".repeat(43));
    clerkMocks.getUserList.mockResolvedValue({
      data: [{ id: "user_existing", externalId: "987654" }],
    });
    clerkMocks.updateUserMetadata.mockResolvedValue({});
    clerkMocks.createSignInToken.mockResolvedValue({ token: "ticket_xyz" });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/oauth/v1/token")) {
        return new Response(JSON.stringify({ access_token: "roblox-token" }), { status: 200 });
      }
      if (url.includes("/oauth/v1/userinfo")) {
        return new Response(
          JSON.stringify({
            sub: "987654",
            name: "RobloxFan",
            nickname: "Roblox Fan",
            preferred_username: "robloxfan",
            picture: "https://tr.rbxcdn.com/a.png",
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected fetch ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await robloxOAuthCallback(
      new Request(`https://luna.test/api/auth/roblox/callback?code=code-1&state=${state}`, {
        headers: { cookie: `${STATE_COOKIE}=${cookie}` },
      }),
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://luna.test/auth/roblox/complete");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(clerkMocks.getUserList).toHaveBeenCalledWith({ externalId: ["987654"], limit: 1 });
    expect(clerkMocks.createUser).not.toHaveBeenCalled();
    expect(clerkMocks.updateUserMetadata).toHaveBeenCalledWith("user_existing", {
      privateMetadata: {
        authProvider: "roblox",
        robloxUserId: "987654",
        robloxUsername: "robloxfan",
        robloxDisplayName: "Roblox Fan",
        robloxAvatarUrl: "https://tr.rbxcdn.com/a.png",
      },
    });
    expect(clerkMocks.createSignInToken).toHaveBeenCalledWith({
      userId: "user_existing",
      expiresInSeconds: ROBLOX_OAUTH_TICKET_TTL_SECONDS,
    });
    const setCookies = response.headers.getSetCookie();
    expect(setCookies.some((c) => c.startsWith(`${STATE_COOKIE}=;`) && c.includes("Max-Age=0"))).toBe(true);
    const ticketCookie = setCookies.find((c) => c.startsWith(`${TICKET_COOKIE}=`));
    expect(ticketCookie).toBeTruthy();
    expect(ticketCookie).toContain("HttpOnly");
    expect(ticketCookie).toContain("Path=/api/auth/roblox");
    expect(ticketCookie).toContain(`Max-Age=${ROBLOX_OAUTH_TICKET_TTL_SECONDS}`);
    expect(ticketCookie).toContain("ticket_xyz");
  });

  it("callback creates a reserved synthetic-email Clerk user for a new Roblox account", async () => {
    const state = "state-new";
    const cookie = encodeOAuthStateCookie(state, "v".repeat(43));
    clerkMocks.getUserList.mockResolvedValue({ data: [] });
    clerkMocks.createUser.mockResolvedValue({ id: "user_new" });
    clerkMocks.createSignInToken.mockResolvedValue({ token: "ticket_new" });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/oauth/v1/token")) {
          return new Response(JSON.stringify({ access_token: "roblox-token" }), { status: 200 });
        }
        return new Response(
          JSON.stringify({ sub: "555", preferred_username: "newbie", nickname: "New Bie" }),
          { status: 200 },
        );
      }),
    );

    const response = await robloxOAuthCallback(
      new Request(`https://luna.test/api/auth/roblox/callback?code=code-2&state=${state}`, {
        headers: { cookie: `${STATE_COOKIE}=${cookie}` },
      }),
    );

    expect(response.headers.get("location")).toBe("https://luna.test/auth/roblox/complete");
    expect(clerkMocks.createUser).toHaveBeenCalledWith({
      externalId: "555",
      emailAddress: ["roblox-555@luna-studio-ai.vercel.app"],
      emailAddressIdentificationStatus: ["reserved"],
      firstName: "New Bie",
      skipPasswordRequirement: true,
      privateMetadata: {
        authProvider: "roblox",
        robloxUserId: "555",
        robloxUsername: "newbie",
        robloxDisplayName: "New Bie",
        robloxAvatarUrl: null,
      },
    });
    expect(clerkMocks.createSignInToken).toHaveBeenCalledWith({
      userId: "user_new",
      expiresInSeconds: ROBLOX_OAUTH_TICKET_TTL_SECONDS,
    });
  });

  it("callback maps token exchange and Clerk failures to the completion page", async () => {
    const state = "state-fail";
    const cookie = encodeOAuthStateCookie(state, "v".repeat(43));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 })),
    );
    const exchangeFailure = await robloxOAuthCallback(
      new Request(`https://luna.test/api/auth/roblox/callback?code=c&state=${state}`, {
        headers: { cookie: `${STATE_COOKIE}=${cookie}` },
      }),
    );
    expect(exchangeFailure.headers.get("location")).toBe("https://luna.test/auth/roblox/complete?error=exchange_failed");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes("/oauth/v1/token")) {
          return new Response(JSON.stringify({ access_token: "t" }), { status: 200 });
        }
        return new Response(JSON.stringify({ sub: "77", preferred_username: "u" }), { status: 200 });
      }),
    );
    clerkMocks.getUserList.mockRejectedValue(new Error("clerk down"));
    const accountFailure = await robloxOAuthCallback(
      new Request(`https://luna.test/api/auth/roblox/callback?code=c&state=${state}`, {
        headers: { cookie: `${STATE_COOKIE}=${cookie}` },
      }),
    );
    expect(accountFailure.headers.get("location")).toBe("https://luna.test/auth/roblox/complete?error=account_unavailable");
  });

  it("ticket endpoint returns the ticket once and clears the cookie", async () => {
    const response = await robloxOAuthTicket(
      new Request("https://luna.test/api/auth/roblox/ticket", {
        headers: { cookie: `other=1; ${TICKET_COOKIE}=ticket_abc` },
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    await expect(response.json()).resolves.toEqual({ ticket: "ticket_abc" });
    const cleared = response.headers.get("set-cookie") ?? "";
    expect(cleared).toContain(`${TICKET_COOKIE}=;`);
    expect(cleared).toContain("Max-Age=0");
    expect(cleared).toContain("HttpOnly");

    const missing = await robloxOAuthTicket(new Request("https://luna.test/api/auth/roblox/ticket"));
    expect(missing.status).toBe(404);
    await expect(missing.json()).resolves.toMatchObject({ code: "TICKET_MISSING" });
  });
});

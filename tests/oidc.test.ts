import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { discoverOidc, finishAuthorization, OidcError, startAuthorization } from "@/lib/oidc";

const stubDiscovery = (doc: Record<string, unknown>): (() => void) => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(doc), {
      status: 200,
      headers: { "content-type": "application/json" },
    })) as typeof fetch;
  return () => {
    globalThis.fetch = realFetch;
  };
};

const oidcConfig = (issuerUrl: string) => ({
  issuerUrl,
  clientId: "mx-alias",
  clientSecret: "secret-value",
  allowedEmail: "admin@example.test",
});

describe("startAuthorization", () => {
  it("builds the authorization URL with discovery and PKCE S256", async () => {
    const issuer = "https://id.start.example.test";
    const restore = stubDiscovery({
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      userinfo_endpoint: `${issuer}/userinfo`,
      jwks_uri: `${issuer}/jwks`,
    });
    try {
      const result = await startAuthorization(
        oidcConfig(issuer),
        "https://app.example.test/api/auth/callback",
      );
      const url = new URL(result.url);
      expect(`${url.origin}${url.pathname}`).toBe(`${issuer}/authorize`);
      expect(url.searchParams.get("response_type")).toBe("code");
      expect(url.searchParams.get("client_id")).toBe("mx-alias");
      expect(url.searchParams.get("redirect_uri")).toBe("https://app.example.test/api/auth/callback");
      expect(url.searchParams.get("scope")).toBe("openid profile email");
      expect(url.searchParams.get("state")).toBe(result.state);
      expect(url.searchParams.get("code_challenge_method")).toBe("S256");
      const challenge = createHash("sha256").update(result.verifier).digest("base64url");
      expect(url.searchParams.get("code_challenge")).toBe(challenge);
      expect(result.verifier).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    } finally {
      restore();
    }
  });

  it("caches discovery per issuer", async () => {
    const issuer = "https://id.cache.example.test";
    let calls = 0;
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          userinfo_endpoint: `${issuer}/userinfo`,
      jwks_uri: `${issuer}/jwks`,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    try {
      await discoverOidc(issuer);
      await discoverOidc(issuer);
      expect(calls).toBe(1);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe("finishAuthorization", () => {
  it("rejects a callback whose state does not match the cookie", async () => {
    const issuer = "https://id.state.example.test";
    const restore = stubDiscovery({
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      userinfo_endpoint: `${issuer}/userinfo`,
      jwks_uri: `${issuer}/jwks`,
    });
    try {
      await expect(
        finishAuthorization(oidcConfig(issuer), {
          callbackUrl: new URL("https://app.example.test/api/auth/callback?code=c&state=wrong"),
          redirectUri: "https://app.example.test/api/auth/callback",
          expectedState: "expected",
          verifier: "verifier",
        }),
      ).rejects.toBeInstanceOf(OidcError);
    } finally {
      restore();
    }
  });
});

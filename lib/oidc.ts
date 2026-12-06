import {
  allowInsecureRequests,
  authorizationCodeGrantRequest,
  calculatePKCECodeChallenge,
  ClientSecretPost,
  discoveryRequest,
  generateRandomCodeVerifier,
  generateRandomState,
  getValidatedIdTokenClaims,
  processAuthorizationCodeResponse,
  processDiscoveryResponse,
  processUserInfoResponse,
  userInfoRequest,
  validateAuthResponse,
  type AuthorizationServer,
  type Client,
} from "oauth4webapi";

import type { OidcConfig } from "@/lib/config";

export class OidcError extends Error {
  override name = "OidcError";
}

// oauth4webapi rejects non-HTTPS endpoints unless this is set. Required for local http issuers in dev.
const transport = {
  [allowInsecureRequests]: process.env.NODE_ENV !== "production",
  signal: () => AbortSignal.timeout(10_000),
};

const discoveryCache = new Map<string, Promise<AuthorizationServer>>();
// ponytail: unbounded single-issuer cache, add eviction if multi-issuer ever happens.

export function discoverOidc(issuerUrl: string): Promise<AuthorizationServer> {
  const cached = discoveryCache.get(issuerUrl);
  if (cached) return cached;
  const pending = (async () => {
    try {
      const issuer = new URL(issuerUrl);
      const response = await discoveryRequest(issuer, transport);
      return await processDiscoveryResponse(issuer, response);
    } catch (error) {
      throw new OidcError(`OIDC discovery failed: ${describe(error)}`, { cause: error });
    }
  })();
  discoveryCache.set(issuerUrl, pending);
  pending.catch(() => discoveryCache.delete(issuerUrl));
  return pending;
}

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export async function startAuthorization(
  oidc: OidcConfig,
  redirectUri: string,
): Promise<{ url: string; state: string; verifier: string }> {
  const server = await discoverOidc(oidc.issuerUrl);
  if (!server.authorization_endpoint || !server.token_endpoint || !server.userinfo_endpoint || !server.jwks_uri) {
    throw new OidcError("OIDC discovery is missing a required endpoint");
  }
  const state = generateRandomState();
  const verifier = generateRandomCodeVerifier();
  const challenge = await calculatePKCECodeChallenge(verifier);
  const url = new URL(server.authorization_endpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", oidc.clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", "openid profile email");
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  return { url: url.toString(), state, verifier };
}

export async function finishAuthorization(
  oidc: OidcConfig,
  opts: { callbackUrl: URL; redirectUri: string; expectedState: string; verifier: string },
): Promise<{ email: string; verified: boolean }> {
  try {
    const server = await discoverOidc(oidc.issuerUrl);
    const client: Client = { client_id: oidc.clientId };
    const params = validateAuthResponse(server, client, opts.callbackUrl, opts.expectedState);
    const tokenResponse = await authorizationCodeGrantRequest(
      server,
      client,
      ClientSecretPost(oidc.clientSecret),
      params,
      opts.redirectUri,
      opts.verifier,
      transport,
    );
    const tokens = await processAuthorizationCodeResponse(server, client, tokenResponse, {
      requireIdToken: true,
    });
    const claims = getValidatedIdTokenClaims(tokens);
    if (!claims?.sub) throw new OidcError("OIDC token response has no subject");
    const userinfoResponse = await userInfoRequest(server, client, tokens.access_token, transport);
    const user = await processUserInfoResponse(server, client, claims.sub, userinfoResponse);
    if (typeof user.email !== "string" || !user.email) throw new OidcError("OIDC userinfo has no email");
    return { email: user.email, verified: user.email_verified !== false };
  } catch (error) {
    if (error instanceof OidcError) throw error;
    throw new OidcError("OIDC sign-in failed", { cause: error });
  }
}

export function isEmailAllowed(actual: string, allowed: string): boolean {
  return actual.toLowerCase() === allowed.toLowerCase();
}

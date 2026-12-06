import { NextResponse } from "next/server";

import { loadConfig } from "@/lib/config";
import { startAuthorization } from "@/lib/oidc";

export async function GET(request: Request): Promise<Response> {
  const oidc = loadConfig().oidc;
  if (!oidc) return NextResponse.redirect(new URL("/login", request.url));
  const redirectUri = new URL("/api/auth/callback", request.url).toString();
  const { url, state, verifier } = await startAuthorization(oidc, redirectUri);
  const response = NextResponse.redirect(url);
  const secure = process.env.NODE_ENV === "production";
  for (const [name, value] of [["oidc_state", state], ["oidc_verifier", verifier]] as const) {
    response.cookies.set(name, value, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 600 });
  }
  return response;
}

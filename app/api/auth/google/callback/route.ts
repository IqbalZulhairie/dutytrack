import { timingSafeEqual } from "node:crypto";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextResponse, type NextRequest } from "next/server";
import { createSession } from "@/lib/auth";
import { batch, getDb, query } from "@/lib/db";

const STATE_COOKIE = "duty_track_google_state";
const VERIFIER_COOKIE = "duty_track_google_verifier";
const OAUTH_COOKIE_PATH = "/api/auth/google";

type GoogleProfile = {
  id: number | string;
  role: string;
  is_active: number | boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function loginRedirect(request: NextRequest, error: string) {
  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("error", error);
  const response = NextResponse.redirect(loginUrl);
  for (const name of [STATE_COOKIE, VERIFIER_COOKIE]) {
    response.cookies.set(name, "", {
      httpOnly: true,
      secure: new URL(request.url).protocol === "https:",
      sameSite: "lax",
      path: OAUTH_COOKIE_PATH,
      maxAge: 0,
    });
  }
  return response;
}

export async function GET(request: NextRequest) {
  const { env } = await getCloudflareContext({ async: true });
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  const redirectUri = env.GOOGLE_REDIRECT_URI?.trim();

  if (!clientId || !clientSecret || !redirectUri) {
    console.error("Google OAuth callback received without complete configuration.");
    return loginRedirect(request, "google_unavailable");
  }

  const providerError = request.nextUrl.searchParams.get("error");
  const code = request.nextUrl.searchParams.get("code");
  const returnedState = request.nextUrl.searchParams.get("state");
  const expectedState = request.cookies.get(STATE_COOKIE)?.value;
  const verifier = request.cookies.get(VERIFIER_COOKIE)?.value;

  if (providerError || !code || !returnedState || !expectedState || !verifier) {
    return loginRedirect(request, "google_failed");
  }
  if (
    !/^[a-f0-9]{64}$/.test(returnedState) ||
    returnedState.length !== expectedState.length ||
    !timingSafeEqual(Buffer.from(returnedState), Buffer.from(expectedState))
  ) {
    return loginRedirect(request, "google_failed");
  }

  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        code_verifier: verifier,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
      }),
      cache: "no-store",
    });
    if (!tokenResponse.ok) {
      throw new Error(`Google token exchange failed (${tokenResponse.status}).`);
    }

    const tokenPayload: unknown = await tokenResponse.json();
    if (!isRecord(tokenPayload) || typeof tokenPayload.access_token !== "string") {
      throw new Error("Google token response did not contain an access token.");
    }

    const userInfoResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenPayload.access_token}` },
      cache: "no-store",
    });
    if (!userInfoResponse.ok) {
      throw new Error(`Google user info request failed (${userInfoResponse.status}).`);
    }

    const userInfo: unknown = await userInfoResponse.json();
    if (
      !isRecord(userInfo) ||
      typeof userInfo.email !== "string" ||
      userInfo.email_verified !== true ||
      typeof userInfo.sub !== "string"
    ) {
      throw new Error("Google did not return a verified email address.");
    }

    const db = await getDb();
    const profiles = await query<GoogleProfile>(
      db,
      `SELECT profiles.id, LOWER(roles.role_name) AS role, profiles.is_active
       FROM profiles
       INNER JOIN roles ON roles.id = profiles.role_id
       WHERE LOWER(profiles.email) = ?
       LIMIT 1`,
      [userInfo.email.trim().toLowerCase()],
    );
    const profile = profiles[0];
    const role = profile?.role.toLowerCase();
    if (
      !profile ||
      !Boolean(profile.is_active) ||
      (role !== "admin" && role !== "staff")
    ) {
      return loginRedirect(request, "google_not_registered");
    }

    await batch(db, [
      {
        sql: "UPDATE profiles SET email_verified = 1 WHERE id = ? AND email_verified = 0",
        values: [profile.id],
      },
      {
        sql: "DELETE FROM email_verification_tokens WHERE user_id = ?",
        values: [profile.id],
      },
    ]);

    await createSession(String(profile.id));
    const destination = role === "admin" ? "/admin" : "/staff";
    const response = NextResponse.redirect(new URL(destination, request.url));
    for (const name of [STATE_COOKIE, VERIFIER_COOKIE]) {
      response.cookies.set(name, "", {
        httpOnly: true,
        secure: new URL(request.url).protocol === "https:",
        sameSite: "lax",
        path: OAUTH_COOKIE_PATH,
        maxAge: 0,
      });
    }
    return response;
  } catch (error) {
    console.error("Google OAuth callback failed.", error);
    return loginRedirect(request, "google_failed");
  }
}

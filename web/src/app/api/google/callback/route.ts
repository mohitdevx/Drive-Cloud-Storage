import { google } from "googleapis";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { createOAuthClient, ensureSyncRootFolder } from "@/lib/google-drive";
import {
  appendSyncLog,
  getGoogleTokens,
  setGoogleTokens,
} from "@/lib/db-store";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const code = request.nextUrl.searchParams.get("code");
  const oauthError = request.nextUrl.searchParams.get("error");
  if (oauthError || !code) {
    return NextResponse.redirect(
      new URL(`/?error=${encodeURIComponent(oauthError || "missing_code")}`, request.url)
    );
  }

  try {
    const redirectUri = `${request.nextUrl.origin}/api/google/callback`;
    const oauth2Client = createOAuthClient(redirectUri);
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);

    let email: string | null = null;
    try {
      const oauth2 = google.oauth2({ version: "v2", auth: oauth2Client });
      const info = await oauth2.userinfo.get();
      email = info.data.email || null;
    } catch {
      // Optional userinfo lookup
    }

    const currTokens = await getGoogleTokens();
    await setGoogleTokens({
      access_token: tokens.access_token || currTokens?.access_token,
      refresh_token: tokens.refresh_token || currTokens?.refresh_token,
      expiry_date: tokens.expiry_date || currTokens?.expiry_date,
      scope: tokens.scope || currTokens?.scope,
      email: email || currTokens?.email || null,
    });

    await ensureSyncRootFolder();
    await appendSyncLog({
      action: "mkdir",
      path: "DriveCloudStorage_Sync",
      message: `Connected Google Drive${email ? ` (${email})` : ""}`,
    });

    return NextResponse.redirect(new URL("/?connected=1", request.url));
  } catch (err) {
    const message = err instanceof Error ? err.message : "oauth_failed";
    return NextResponse.redirect(
      new URL(`/?error=${encodeURIComponent(message)}`, request.url)
    );
  }
}

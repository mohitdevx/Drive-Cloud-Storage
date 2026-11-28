import crypto from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME } from "./auth-constants";
import { getAgentKey, getSessionSecret } from "./db-store";
import { getAppCredentials } from "./env";

export { SESSION_COOKIE_NAME };

async function getJwtKey(): Promise<Uint8Array> {
  const secret = await getSessionSecret();
  return new TextEncoder().encode(secret);
}

export function verifyAppCredentials(username: string, password: string): boolean {
  const expected = getAppCredentials();
  const userMatch =
    username.length === expected.username.length &&
    crypto.timingSafeEqual(Buffer.from(username), Buffer.from(expected.username));
  const passMatch =
    password.length === expected.password.length &&
    crypto.timingSafeEqual(Buffer.from(password), Buffer.from(expected.password));
  return userMatch && passMatch;
}

export async function createSessionToken(username: string): Promise<string> {
  return new SignJWT({ sub: username })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(await getJwtKey());
}

export async function verifySessionToken(token: string): Promise<{ sub: string } | null> {
  try {
    const { payload } = await jwtVerify(token, await getJwtKey());
    if (typeof payload.sub === "string") {
      return { sub: payload.sub };
    }
    return null;
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<string | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const verified = await verifySessionToken(token);
  return verified?.sub || null;
}

export async function verifyAgentKey(providedKey: string | null): Promise<boolean> {
  if (!providedKey) return false;
  const expected = await getAgentKey();
  if (providedKey.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(providedKey), Buffer.from(expected));
}

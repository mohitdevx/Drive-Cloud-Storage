import fs from "node:fs";
import path from "node:path";

function parseEnvFile(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) return {};
  const content = fs.readFileSync(filePath, "utf8");
  const result: Record<string, string> = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed
      .slice(eqIdx + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    if (key) result[key] = val;
  }
  return result;
}

// Fallback to root ../.env so existing `client` / `secret` keys work out of the box
const rootEnv = parseEnvFile(path.resolve(process.cwd(), "..", ".env"));

export function getEnv(key: string, fallbackKey?: string): string {
  return (
    process.env[key] ||
    (fallbackKey ? process.env[fallbackKey] : "") ||
    rootEnv[key] ||
    (fallbackKey ? rootEnv[fallbackKey] : "") ||
    ""
  );
}

export function getGoogleCredentials() {
  const clientId = getEnv("GOOGLE_CLIENT_ID", "client");
  const clientSecret = getEnv("GOOGLE_CLIENT_SECRET", "secret");
  return { clientId, clientSecret };
}

export function getAppCredentials() {
  const username = getEnv("APP_USERNAME") || "admin";
  const password = getEnv("APP_PASSWORD") || "admin123";
  return { username, password };
}

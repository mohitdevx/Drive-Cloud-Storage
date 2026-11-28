import { google, drive_v3 } from "googleapis";
import { Readable } from "node:stream";
import {
  getConfigValue,
  getGoogleTokens,
  setConfigValue,
  setGoogleTokens,
} from "./db-store";
import { getGoogleCredentials } from "./env";

export const DRIVE_ROOT_NAME = "DriveCloudStorage_Sync";

export function createOAuthClient(redirectUri?: string) {
  const { clientId, clientSecret } = getGoogleCredentials();
  if (!clientId || !clientSecret) {
    throw new Error("Missing Google OAuth credentials (client/secret) in .env");
  }
  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

export function getGoogleAuthUrl(origin: string): string {
  const redirectUri = `${origin}/api/google/callback`;
  const oauth2Client = createOAuthClient(redirectUri);
  return oauth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: [
      "https://www.googleapis.com/auth/drive",
      "https://www.googleapis.com/auth/userinfo.email",
    ],
  });
}

export async function getAuthenticatedDrive(): Promise<{
  drive: drive_v3.Drive;
  oauth2Client: InstanceType<typeof google.auth.OAuth2>;
}> {
  const googleTokens = await getGoogleTokens();
  if (!googleTokens?.refresh_token && !googleTokens?.access_token) {
    throw new Error("Google Drive is not connected yet. Connect your Google account first.");
  }

  const oauth2Client = createOAuthClient();
  oauth2Client.setCredentials({
    access_token: googleTokens.access_token || undefined,
    refresh_token: googleTokens.refresh_token || undefined,
    expiry_date: googleTokens.expiry_date || undefined,
  });

  oauth2Client.on("tokens", async (tokens) => {
    const curr = await getGoogleTokens();
    await setGoogleTokens({
      ...curr,
      access_token: tokens.access_token || curr?.access_token,
      refresh_token: tokens.refresh_token || curr?.refresh_token,
      expiry_date: tokens.expiry_date || curr?.expiry_date,
    });
  });

  const drive = google.drive({ version: "v3", auth: oauth2Client });
  return { drive, oauth2Client };
}

export async function ensureSyncRootFolder(): Promise<string> {
  const driveRootFolderId = await getConfigValue<string | null>("driveRootFolderId", null);
  const { drive } = await getAuthenticatedDrive();

  if (driveRootFolderId) {
    try {
      const check = await drive.files.get({
        fileId: driveRootFolderId,
        fields: "id, trashed",
      });
      if (check.data.id && !check.data.trashed) {
        return check.data.id;
      }
    } catch {
      // Recreate below
    }
  }

  const list = await drive.files.list({
    q: `name='${DRIVE_ROOT_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`,
    fields: "files(id, name)",
    spaces: "drive",
  });

  const existing = list.data.files?.[0]?.id;
  if (existing) {
    await setConfigValue("driveRootFolderId", existing);
    return existing;
  }

  const created = await drive.files.create({
    requestBody: {
      name: DRIVE_ROOT_NAME,
      mimeType: "application/vnd.google-apps.folder",
    },
    fields: "id",
  });

  const rootId = created.data.id;
  if (!rootId) throw new Error("Failed to create sync root folder in Google Drive");
  await setConfigValue("driveRootFolderId", rootId);
  return rootId;
}

export async function uploadBufferToDrive(opts: {
  name: string;
  mimeType: string;
  parentId: string;
  buffer: Buffer;
}) {
  const { drive } = await getAuthenticatedDrive();
  const res = await drive.files.create({
    requestBody: {
      name: opts.name,
      parents: [opts.parentId],
    },
    media: {
      mimeType: opts.mimeType || "application/octet-stream",
      body: Readable.from(opts.buffer),
    },
    fields: "id, name, mimeType, size, modifiedTime, md5Checksum",
  });
  return res.data;
}

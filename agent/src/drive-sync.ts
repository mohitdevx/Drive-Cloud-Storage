import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { drive_v3, google } from "googleapis";
import { decryptBuffer, encryptBuffer } from "./crypto";

export interface RemoteSyncState {
  googleConfigured: boolean;
  googleCredentials: { clientId: string; clientSecret: string };
  googleTokens: {
    access_token?: string | null;
    refresh_token?: string | null;
    expiry_date?: number | null;
  } | null;
  driveRootFolderId: string | null;
  trackedFolders: {
    id: string;
    localPath: string;
    label: string;
    driveFolderId: string | null;
    ignorePatterns: string[];
    enabled: boolean;
  }[];
}

export function createDriveClient(state: RemoteSyncState): drive_v3.Drive {
  const { clientId, clientSecret } = state.googleCredentials;
  const oauth2 = new google.auth.OAuth2(clientId, clientSecret);
  oauth2.setCredentials({
    access_token: state.googleTokens?.access_token || undefined,
    refresh_token: state.googleTokens?.refresh_token || undefined,
    expiry_date: state.googleTokens?.expiry_date || undefined,
  });
  return google.drive({ version: "v3", auth: oauth2 });
}

function md5File(filePath: string): string {
  const hash = crypto.createHash("md5");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function shouldIgnore(relPath: string, ignorePatterns: string[]): boolean {
  const parts = relPath.split(path.sep);
  return parts.some((p) => ignorePatterns.includes(p));
}

export async function ensureDriveSubfolder(
  drive: drive_v3.Drive,
  name: string,
  parentId: string
): Promise<string> {
  const escaped = name.replace(/'/g, "\\'");
  const existing = await drive.files.list({
    q: `name='${escaped}' and '${parentId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
    fields: "files(id)",
  });
  if (existing.data.files?.[0]?.id) {
    return existing.data.files[0].id;
  }
  const created = await drive.files.create({
    requestBody: {
      name,
      mimeType: "application/vnd.google-apps.folder",
      parents: [parentId],
    },
    fields: "id",
  });
  if (!created.data.id) throw new Error(`Failed to create Drive folder ${name}`);
  return created.data.id;
}

export async function syncSingleFile(
  drive: drive_v3.Drive,
  localRoot: string,
  filePath: string,
  driveRootFolderId: string
): Promise<"uploaded" | "skipped"> {
  const rel = path.relative(localRoot, filePath);
  const parts = rel.split(path.sep);
  const fileName = parts.pop()!;

  let currentParentId = driveRootFolderId;
  for (const dirName of parts) {
    currentParentId = await ensureDriveSubfolder(drive, dirName, currentParentId);
  }

  const passphrase = process.env.ENCRYPTION_PASSPHRASE || "";
  const rawBuffer = fs.readFileSync(filePath);
  const uploadBuffer = passphrase ? encryptBuffer(rawBuffer, passphrase) : rawBuffer;
  const uploadName = passphrase && !fileName.endsWith(".enc") ? `${fileName}.enc` : fileName;

  const localMd5 = crypto.createHash("md5").update(uploadBuffer).digest("hex");
  const escaped = uploadName.replace(/'/g, "\\'");
  const existing = await drive.files.list({
    q: `name='${escaped}' and '${currentParentId}' in parents and trashed=false`,
    fields: "files(id, md5Checksum)",
  });

  const existingFile = existing.data.files?.[0];
  if (!passphrase && existingFile?.md5Checksum === localMd5) {
    return "skipped";
  }

  const fileSize = uploadBuffer.length;
  let lastPct = -1;
  const onUploadProgress = (evt: { bytesRead: number }) => {
    if (!fileSize) return;
    const pct = Math.min(100, Math.round((evt.bytesRead / fileSize) * 100));
    if (pct >= lastPct + 20 || pct === 100) {
      lastPct = pct;
      console.log(`[upload] ${rel}: ${pct}%`);
    }
  };

  if (existingFile?.id) {
    await drive.files.update(
      {
        fileId: existingFile.id,
        media: { body: Readable.from(uploadBuffer) },
      },
      { onUploadProgress }
    );
  } else {
    await drive.files.create(
      {
        requestBody: { name: uploadName, parents: [currentParentId] },
        media: { body: Readable.from(uploadBuffer) },
      },
      { onUploadProgress }
    );
  }
  return "uploaded";
}

export async function syncTrackedFolder(
  drive: drive_v3.Drive,
  localRoot: string,
  parentDriveId: string,
  label: string,
  ignorePatterns: string[]
): Promise<{ driveFolderId: string; fileCount: number; uploadedCount: number }> {
  const driveFolderId = await ensureDriveSubfolder(drive, label, parentDriveId);
  let fileCount = 0;
  let uploadedCount = 0;

  async function walk(dir: string) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const rel = path.relative(localRoot, fullPath);
      if (shouldIgnore(rel, ignorePatterns)) continue;

      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile()) {
        fileCount++;
        const result = await syncSingleFile(drive, localRoot, fullPath, driveFolderId);
        if (result === "uploaded") uploadedCount++;
      }
    }
  }

  await walk(localRoot);
  return { driveFolderId, fileCount, uploadedCount };
}

export async function restoreDriveFolder(
  drive: drive_v3.Drive,
  driveFolderId: string,
  targetLocalDir: string
): Promise<number> {
  fs.mkdirSync(targetLocalDir, { recursive: true });
  let restored = 0;

  const list = await drive.files.list({
    q: `'${driveFolderId}' in parents and trashed=false`,
    fields: "files(id, name, mimeType)",
    pageSize: 500,
  });

  for (const item of list.data.files || []) {
    if (!item.id || !item.name) continue;
    const dest = path.join(targetLocalDir, item.name);

    if (item.mimeType === "application/vnd.google-apps.folder") {
      restored += await restoreDriveFolder(drive, item.id, dest);
    } else {
      const res = await drive.files.get(
        { fileId: item.id, alt: "media" },
        { responseType: "stream" }
      );
      await new Promise<void>((resolve, reject) => {
        const ws = fs.createWriteStream(dest);
        res.data.pipe(ws);
        ws.on("finish", () => resolve());
        ws.on("error", reject);
      });
      restored++;
    }
  }

  return restored;
}

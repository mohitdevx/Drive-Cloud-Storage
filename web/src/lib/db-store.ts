import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  appConfig,
  devices,
  localFolderNodes,
  syncLogs,
  trackedFolders,
} from "@/db/schema";

export interface GoogleTokens {
  access_token?: string | null;
  refresh_token?: string | null;
  expiry_date?: number | null;
  scope?: string | null;
  email?: string | null;
}

const LEGACY_STORE_PATH = path.resolve(process.cwd(), "data", "store.json");
let migrationAttempted = false;

async function ensureLegacyMigrated() {
  if (migrationAttempted) return;
  migrationAttempted = true;
  if (!fs.existsSync(LEGACY_STORE_PATH)) return;

  try {
    const existingSecret = await db
      .select()
      .from(appConfig)
      .where(eq(appConfig.key, "sessionSecret"));
    if (existingSecret.length > 0) return;

    const raw = JSON.parse(fs.readFileSync(LEGACY_STORE_PATH, "utf8"));
    const pairs: [string, unknown][] = [
      ["sessionSecret", raw.sessionSecret || crypto.randomBytes(32).toString("hex")],
      ["agentKey", raw.agentKey || crypto.randomBytes(24).toString("hex")],
      ["googleTokens", raw.googleTokens || null],
      ["driveRootFolderId", raw.driveRootFolderId || null],
    ];
    for (const [key, value] of pairs) {
      if (value !== undefined) {
        await db
          .insert(appConfig)
          .values({ key, value: value as Record<string, unknown> })
          .onConflictDoNothing();
      }
    }
    if (Array.isArray(raw.trackedFolders)) {
      for (const tf of raw.trackedFolders) {
        await db
          .insert(trackedFolders)
          .values({
            id: tf.id || crypto.randomUUID(),
            deviceId: "default",
            localPath: tf.localPath,
            label: tf.label,
            driveFolderId: tf.driveFolderId || null,
            ignorePatterns: tf.ignorePatterns || ["node_modules", ".git", ".next"],
            enabled: Boolean(tf.enabled),
            lastSyncedAt: tf.lastSyncedAt ? new Date(tf.lastSyncedAt) : null,
            fileCount: Number(tf.fileCount || 0),
            status: tf.status || "idle",
          })
          .onConflictDoNothing();
      }
    }
  } catch {
    // Non-fatal if legacy JSON is malformed
  }
}

export async function getConfigValue<T>(key: string, defaultValue?: T): Promise<T> {
  await ensureLegacyMigrated();
  const rows = await db.select().from(appConfig).where(eq(appConfig.key, key));
  if (rows.length > 0) {
    return rows[0].value as T;
  }
  if (defaultValue !== undefined) {
    await db
      .insert(appConfig)
      .values({ key, value: defaultValue as Record<string, unknown> })
      .onConflictDoNothing();
    return defaultValue;
  }
  return undefined as T;
}

export async function setConfigValue(key: string, value: unknown): Promise<void> {
  await ensureLegacyMigrated();
  await db
    .insert(appConfig)
    .values({ key, value: value as Record<string, unknown>, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: appConfig.key,
      set: { value: value as Record<string, unknown>, updatedAt: new Date() },
    });
}

export async function getSessionSecret(): Promise<string> {
  return getConfigValue<string>(
    "sessionSecret",
    process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex")
  );
}

export async function getAgentKey(): Promise<string> {
  return getConfigValue<string>(
    "agentKey",
    process.env.AGENT_API_KEY || crypto.randomBytes(24).toString("hex")
  );
}

export async function getGoogleTokens(): Promise<GoogleTokens | null> {
  return getConfigValue<GoogleTokens | null>("googleTokens", null);
}

export async function setGoogleTokens(tokens: GoogleTokens | null): Promise<void> {
  await setConfigValue("googleTokens", tokens);
}

export async function appendSyncLog(entry: {
  action: string;
  path: string;
  message: string;
}) {
  await db.insert(syncLogs).values({
    id: crypto.randomUUID(),
    timestamp: new Date(),
    action: entry.action,
    path: entry.path,
    message: entry.message,
  });
}

export async function getRecentSyncLogs(limit = 50) {
  return db.select().from(syncLogs).orderBy(desc(syncLogs.timestamp)).limit(limit);
}

export async function upsertDeviceTree(opts: {
  deviceId: string;
  hostName: string;
  homeDir: string;
  nodes: { name: string; path: string; parentPath: string | null; hasChildren: boolean }[];
}) {
  await db
    .insert(devices)
    .values({
      id: opts.deviceId,
      hostName: opts.hostName,
      homeDir: opts.homeDir,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: devices.id,
      set: {
        hostName: opts.hostName,
        homeDir: opts.homeDir,
        updatedAt: new Date(),
      },
    });

  await db.delete(localFolderNodes).where(eq(localFolderNodes.deviceId, opts.deviceId));
  if (opts.nodes.length > 0) {
    await db.insert(localFolderNodes).values(
      opts.nodes.map((n) => ({
        id: `${opts.deviceId}:${n.path}`,
        deviceId: opts.deviceId,
        name: n.name,
        path: n.path,
        parentPath: n.parentPath,
        hasChildren: n.hasChildren,
      }))
    );
  }
}

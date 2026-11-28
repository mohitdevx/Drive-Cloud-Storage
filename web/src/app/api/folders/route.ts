import crypto from "node:crypto";
import path from "node:path";
import { desc, eq, sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import {
  devices,
  fileChunks,
  fileIndex,
  localFolderNodes,
  trackedFolders,
} from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import {
  getAgentKey,
  getConfigValue,
  getGoogleTokens,
  getRecentSyncLogs,
} from "@/lib/db-store";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const requestedDeviceId = request.nextUrl.searchParams.get("deviceId");

  const [
    googleTokens,
    driveRootFolderId,
    agentKey,
    allDevices,
    allTracked,
    logs,
    analyticsRows,
    chunkGroups,
  ] = await Promise.all([
    getGoogleTokens(),
    getConfigValue<string | null>("driveRootFolderId", null),
    getAgentKey(),
    db.select().from(devices).orderBy(desc(devices.updatedAt)),
    db.select().from(trackedFolders),
    getRecentSyncLogs(50),
    db
      .select({
        totalFiles: sql<number>`count(*)::int`,
        encryptedFiles: sql<number>`count(*) filter (where ${fileIndex.isEncrypted} = true)::int`,
        totalBytes: sql<number>`coalesce(sum(${fileIndex.size}), 0)::bigint`,
      })
      .from(fileIndex),
    db
      .select({
        fileGroupId: fileChunks.fileGroupId,
        fileName: fileChunks.fileName,
        chunkCount: sql<number>`count(*)::int`,
        totalBytes: sql<number>`coalesce(sum(${fileChunks.byteSize}), 0)::bigint`,
      })
      .from(fileChunks)
      .groupBy(fileChunks.fileGroupId, fileChunks.fileName),
  ]);

  const activeDevice =
    allDevices.find((d) => d.id === requestedDeviceId) || allDevices[0] || null;

  const nodes = activeDevice
    ? await db
        .select()
        .from(localFolderNodes)
        .where(eq(localFolderNodes.deviceId, activeDevice.id))
    : [];

  return NextResponse.json({
    googleConnected: Boolean(
      googleTokens?.refresh_token || googleTokens?.access_token
    ),
    googleEmail: googleTokens?.email || null,
    driveRootFolderId,
    agentKey,
    devices: allDevices,
    localTree: activeDevice
      ? {
          hostName: activeDevice.hostName,
          homeDir: activeDevice.homeDir,
          nodes,
          updatedAt: activeDevice.updatedAt.toISOString(),
        }
      : { hostName: "", homeDir: "", nodes: [], updatedAt: null },
    trackedFolders: allTracked,
    syncLogs: logs,
    analytics: analyticsRows[0] || {
      totalFiles: 0,
      encryptedFiles: 0,
      totalBytes: 0,
    },
    chunkGroups,
  });
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await request.json();
    const localPath = String(body?.localPath || "").trim();
    const deviceId = String(body?.deviceId || "default");
    if (!localPath) {
      return NextResponse.json({ error: "localPath is required" }, { status: 400 });
    }

    const label = String(body?.label || path.basename(localPath) || localPath);
    const ignorePatterns = Array.isArray(body?.ignorePatterns)
      ? body.ignorePatterns.map(String)
      : ["node_modules", ".git", ".next", "__pycache__", ".venv", "dist"];

    const existing = await db
      .select()
      .from(trackedFolders)
      .where(eq(trackedFolders.localPath, localPath));

    if (existing.length > 0) {
      const curr = existing[0];
      await db
        .update(trackedFolders)
        .set({
          enabled: typeof body?.enabled === "boolean" ? body.enabled : !curr.enabled,
        })
        .where(eq(trackedFolders.id, curr.id));
    } else {
      await db.insert(trackedFolders).values({
        id: crypto.randomUUID(),
        deviceId,
        localPath,
        label,
        driveFolderId: null,
        ignorePatterns,
        enabled: true,
        lastSyncedAt: null,
        fileCount: 0,
        status: "idle",
      });
    }

    const updated = await db.select().from(trackedFolders);
    return NextResponse.json({ trackedFolders: updated });
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const id = request.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

  await db.delete(trackedFolders).where(eq(trackedFolders.id, id));
  const updated = await db.select().from(trackedFolders);
  return NextResponse.json({ trackedFolders: updated });
}

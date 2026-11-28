import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { trackedFolders } from "@/db/schema";
import { verifyAgentKey } from "@/lib/auth";
import {
  appendSyncLog,
  getConfigValue,
  getGoogleTokens,
  upsertDeviceTree,
} from "@/lib/db-store";
import { getGoogleCredentials } from "@/lib/env";

export async function GET(request: NextRequest) {
  const agentKey = request.headers.get("x-agent-key");
  if (!(await verifyAgentKey(agentKey))) {
    return NextResponse.json({ error: "Invalid agent key" }, { status: 401 });
  }

  const [googleTokens, driveRootFolderId, enabledFolders] = await Promise.all([
    getGoogleTokens(),
    getConfigValue<string | null>("driveRootFolderId", null),
    db.select().from(trackedFolders).where(eq(trackedFolders.enabled, true)),
  ]);
  const { clientId, clientSecret } = getGoogleCredentials();

  return NextResponse.json({
    googleConfigured: Boolean(
      googleTokens?.refresh_token || googleTokens?.access_token
    ),
    googleCredentials: { clientId, clientSecret },
    googleTokens,
    driveRootFolderId,
    trackedFolders: enabledFolders,
  });
}

export async function POST(request: NextRequest) {
  const agentKey = request.headers.get("x-agent-key");
  if (!(await verifyAgentKey(agentKey))) {
    return NextResponse.json({ error: "Invalid agent key" }, { status: 401 });
  }

  try {
    const body = await request.json();

    if (body?.type === "local_tree") {
      const hostName = String(body.hostName || "default");
      const homeDir = String(body.homeDir || "");
      const deviceId = String(body.deviceId || hostName);
      const nodes = Array.isArray(body.nodes) ? body.nodes : [];

      await upsertDeviceTree({ deviceId, hostName, homeDir, nodes });
      return NextResponse.json({ ok: true, count: nodes.length });
    }

    if (body?.type === "folder_status") {
      const folderId = String(body.id || "");
      await db
        .update(trackedFolders)
        .set({
          ...(body.driveFolderId ? { driveFolderId: String(body.driveFolderId) } : {}),
          ...(typeof body.fileCount === "number" ? { fileCount: body.fileCount } : {}),
          ...(body.status ? { status: String(body.status) } : {}),
          ...(body.lastSyncedAt ? { lastSyncedAt: new Date(body.lastSyncedAt) } : {}),
        })
        .where(eq(trackedFolders.id, folderId));
      return NextResponse.json({ ok: true });
    }

    if (body?.type === "log") {
      await appendSyncLog({
        action: String(body.action || "upload"),
        path: String(body.path || ""),
        message: String(body.message || ""),
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown payload type" }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }
}

import crypto from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { fileChunks } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { appendSyncLog } from "@/lib/db-store";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const fileGroupId = request.nextUrl.searchParams.get("fileGroupId");
  if (!fileGroupId) {
    const all = await db.select().from(fileChunks).orderBy(asc(fileChunks.chunkIndex));
    return NextResponse.json({ chunks: all });
  }

  const chunks = await db
    .select()
    .from(fileChunks)
    .where(eq(fileChunks.fileGroupId, fileGroupId))
    .orderBy(asc(fileChunks.chunkIndex));
  return NextResponse.json({ chunks });
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await request.json();
    const fileGroupId = String(body?.fileGroupId || "");
    const fileName = String(body?.fileName || "");
    const chunkIndex = Number(body?.chunkIndex);
    const driveChunkId = String(body?.driveChunkId || "");
    const byteSize = Number(body?.byteSize || 0);
    const sha256 = String(body?.sha256 || "");

    if (!fileGroupId || !fileName || !driveChunkId || Number.isNaN(chunkIndex)) {
      return NextResponse.json({ error: "Missing chunk metadata" }, { status: 400 });
    }

    await db.insert(fileChunks).values({
      id: crypto.randomUUID(),
      fileGroupId,
      fileName,
      chunkIndex,
      driveChunkId,
      byteSize,
      sha256,
    });

    if (chunkIndex === 0) {
      await appendSyncLog({
        action: "upload",
        path: fileName,
        message: `Started chunked upload for "${fileName}"`,
      });
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Failed to save chunk metadata" }, { status: 500 });
  }
}

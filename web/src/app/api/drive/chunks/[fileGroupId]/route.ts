import { asc, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { Readable } from "node:stream";
import { db } from "@/db";
import { fileChunks } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { getAuthenticatedDrive } from "@/lib/google-drive";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ fileGroupId: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { fileGroupId } = await context.params;
  const chunks = await db
    .select()
    .from(fileChunks)
    .where(eq(fileChunks.fileGroupId, fileGroupId))
    .orderBy(asc(fileChunks.chunkIndex));

  if (chunks.length === 0) {
    return NextResponse.json({ error: "Chunked file not found" }, { status: 404 });
  }

  const { drive } = await getAuthenticatedDrive();
  const fileName = encodeURIComponent(chunks[0].fileName);

  const stream = new ReadableStream({
    async start(controller) {
      try {
        for (const chunk of chunks) {
          const res = await drive.files.get(
            { fileId: chunk.driveChunkId, alt: "media" },
            { responseType: "stream" }
          );
          for await (const data of res.data as Readable) {
            controller.enqueue(new Uint8Array(data));
          }
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${fileName}`,
    },
  });
}

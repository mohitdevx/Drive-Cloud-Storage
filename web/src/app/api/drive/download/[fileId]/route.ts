import { NextRequest, NextResponse } from "next/server";
import { Readable } from "node:stream";
import { getSessionUser } from "@/lib/auth";
import { getAuthenticatedDrive } from "@/lib/google-drive";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ fileId: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { fileId } = await context.params;
  try {
    const { drive } = await getAuthenticatedDrive();
    const meta = await drive.files.get({
      fileId,
      fields: "name, mimeType",
    });

    const res = await drive.files.get(
      { fileId, alt: "media" },
      { responseType: "stream" }
    );

    const webStream = Readable.toWeb(res.data as Readable) as ReadableStream;
    const fileName = encodeURIComponent(meta.data.name || "download");

    return new NextResponse(webStream, {
      headers: {
        "Content-Type": meta.data.mimeType || "application/octet-stream",
        "Content-Disposition": `attachment; filename*=UTF-8''${fileName}`,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Download failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

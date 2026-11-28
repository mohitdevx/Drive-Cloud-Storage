import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { ensureSyncRootFolder, getAuthenticatedDrive } from "@/lib/google-drive";
import { appendSyncLog } from "@/lib/db-store";

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await request.json();
    const name = String(body?.name || "").trim();
    const mimeType = String(body?.mimeType || "application/octet-stream");
    const size = Number(body?.size || 0);
    const rootId = await ensureSyncRootFolder();
    const parentId = String(body?.parentId || rootId);

    if (!name) {
      return NextResponse.json({ error: "File name is required" }, { status: 400 });
    }

    const { oauth2Client } = await getAuthenticatedDrive();
    const tokenRes = await oauth2Client.getAccessToken();
    const accessToken = tokenRes.token;
    if (!accessToken) {
      return NextResponse.json({ error: "Unable to obtain Google access token" }, { status: 401 });
    }

    const origin = request.headers.get("origin") || request.nextUrl.origin;
    const initRes = await fetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json; charset=UTF-8",
          Origin: origin,
          "X-Upload-Content-Type": mimeType,
          ...(size > 0 ? { "X-Upload-Content-Length": String(size) } : {}),
        },
        body: JSON.stringify({
          name,
          parents: [parentId],
        }),
      }
    );

    if (!initRes.ok) {
      const errText = await initRes.text();
      return NextResponse.json(
        { error: `Failed to initiate Drive upload: ${errText}` },
        { status: initRes.status }
      );
    }

    const uploadUrl = initRes.headers.get("location");
    if (!uploadUrl) {
      return NextResponse.json({ error: "Missing resumable upload Location header" }, { status: 500 });
    }

    return NextResponse.json({ uploadUrl });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to start upload session";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await request.json();
    const name = String(body?.name || "file");
    const size = Number(body?.size || 0);
    appendSyncLog({
      action: "upload",
      path: name,
      message: `Uploaded "${name}" (${size} bytes) to Google Drive`,
    });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await request.json();
    const uploadUrl = String(body?.uploadUrl || "");
    const name = String(body?.name || "file");

    if (uploadUrl.startsWith("https://www.googleapis.com/upload/drive/")) {
      const { oauth2Client } = await getAuthenticatedDrive();
      const tokenRes = await oauth2Client.getAccessToken();
      if (tokenRes.token) {
        await fetch(uploadUrl, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${tokenRes.token}` },
        }).catch(() => {});
      }
    }

    appendSyncLog({
      action: "delete",
      path: name,
      message: `Cancelled upload "${name}"`,
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Failed to cancel upload" }, { status: 500 });
  }
}

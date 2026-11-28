import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { fileIndex } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { appendSyncLog } from "@/lib/db-store";
import {
  ensureSyncRootFolder,
  getAuthenticatedDrive,
  uploadBufferToDrive,
} from "@/lib/google-drive";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { drive } = await getAuthenticatedDrive();
    const rootId = await ensureSyncRootFolder();
    const folderId = request.nextUrl.searchParams.get("folderId") || rootId;

    const [aboutRes, listRes] = await Promise.all([
      drive.about.get({ fields: "storageQuota, user(emailAddress, displayName)" }),
      drive.files.list({
        q: `'${folderId}' in parents and trashed=false`,
        fields: "files(id, name, mimeType, size, modifiedTime, webViewLink, md5Checksum)",
        orderBy: "folder,name",
        pageSize: 200,
      }),
    ]);

    const listedFiles = listRes.data.files || [];

    // Index metadata into Postgres for instant search (non-blocking)
    if (listedFiles.length > 0) {
      Promise.all(
        listedFiles
          .filter((f) => f.id && f.name)
          .map((f) =>
            db
              .insert(fileIndex)
              .values({
                driveFileId: f.id!,
                name: f.name!,
                mimeType: f.mimeType || "application/octet-stream",
                size: Number(f.size || 0),
                md5Checksum: f.md5Checksum || null,
                isEncrypted: f.name!.endsWith(".enc"),
                parentDriveId: folderId,
                modifiedTime: f.modifiedTime ? new Date(f.modifiedTime) : null,
                indexedAt: new Date(),
              })
              .onConflictDoUpdate({
                target: fileIndex.driveFileId,
                set: {
                  name: f.name!,
                  size: Number(f.size || 0),
                  md5Checksum: f.md5Checksum || null,
                  modifiedTime: f.modifiedTime ? new Date(f.modifiedTime) : null,
                  indexedAt: new Date(),
                },
              })
          )
      ).catch(() => {});
    }

    return NextResponse.json({
      rootFolderId: rootId,
      currentFolderId: folderId,
      quota: aboutRes.data.storageQuota || null,
      googleUser: aboutRes.data.user || null,
      files: listedFiles,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to list Drive files";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const contentType = request.headers.get("content-type") || "";
    const rootId = await ensureSyncRootFolder();

    if (contentType.includes("application/json")) {
      const body = await request.json();
      const folderName = String(body?.name || "").trim();
      const parentId = String(body?.parentId || rootId);
      if (!folderName) {
        return NextResponse.json({ error: "Folder name is required" }, { status: 400 });
      }
      const { drive } = await getAuthenticatedDrive();
      const created = await drive.files.create({
        requestBody: {
          name: folderName,
          mimeType: "application/vnd.google-apps.folder",
          parents: [parentId],
        },
        fields: "id, name, mimeType, modifiedTime",
      });
      appendSyncLog({
        action: "mkdir",
        path: folderName,
        message: `Created Drive folder "${folderName}"`,
      });
      return NextResponse.json({ file: created.data });
    }

    const formData = await request.formData();
    const file = formData.get("file");
    const parentId = String(formData.get("parentId") || rootId);
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "File is required" }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const uploaded = await uploadBufferToDrive({
      name: file.name,
      mimeType: file.type || "application/octet-stream",
      parentId,
      buffer,
    });

    appendSyncLog({
      action: "upload",
      path: file.name,
      message: `Uploaded "${file.name}" (${buffer.length} bytes)`,
    });

    return NextResponse.json({ file: uploaded });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const fileId = request.nextUrl.searchParams.get("fileId");
  const name = request.nextUrl.searchParams.get("name") || fileId || "unknown";
  if (!fileId) {
    return NextResponse.json({ error: "fileId is required" }, { status: 400 });
  }

  try {
    const { drive } = await getAuthenticatedDrive();
    await drive.files.delete({ fileId });
    await db.delete(fileIndex).where(eq(fileIndex.driveFileId, fileId));
    await appendSyncLog({
      action: "delete",
      path: name,
      message: `Deleted "${name}" from Google Drive`,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Delete failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

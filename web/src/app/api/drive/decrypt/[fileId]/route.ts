import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { promisify } from "node:util";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getAuthenticatedDrive } from "@/lib/google-drive";

const execFileAsync = promisify(execFile);
const NATIVE_BIN = path.resolve(
  process.cwd(),
  "..",
  "native-crypto",
  "target",
  "release",
  "denc"
);

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ fileId: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { fileId } = await context.params;
  let tmpIn = "";
  let tmpOut = "";

  try {
    const body = await request.json();
    const passphrase = String(body?.passphrase || "");
    if (!passphrase) {
      return NextResponse.json({ error: "Passphrase is required" }, { status: 400 });
    }

    const { drive } = await getAuthenticatedDrive();
    const meta = await drive.files.get({ fileId, fields: "name" });
    const rawName = meta.data.name || "file.enc";
    const outName = rawName.endsWith(".enc") ? rawName.slice(0, -4) : rawName;

    const res = await drive.files.get(
      { fileId, alt: "media" },
      { responseType: "stream" }
    );

    const id = crypto.randomUUID();
    tmpIn = path.join(os.tmpdir(), `denc-in-${id}.enc`);
    tmpOut = path.join(os.tmpdir(), `denc-out-${id}`);

    await new Promise<void>((resolve, reject) => {
      const ws = fs.createWriteStream(tmpIn);
      (res.data as Readable).pipe(ws);
      ws.on("finish", () => resolve());
      ws.on("error", reject);
    });

    if (fs.existsSync(NATIVE_BIN)) {
      await execFileAsync(NATIVE_BIN, ["decrypt", tmpIn, tmpOut, passphrase]);
    } else {
      const payload = fs.readFileSync(tmpIn);
      const salt = payload.subarray(4, 20);
      const iv = payload.subarray(20, 32);
      const cipherText = payload.subarray(32, payload.length - 16);
      const tag = payload.subarray(payload.length - 16);
      const key = Buffer.from(
        crypto.hkdfSync("sha256", passphrase, salt, Buffer.from("drive-cloud-storage-v1"), 32)
      );
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      fs.writeFileSync(tmpOut, Buffer.concat([decipher.update(cipherText), decipher.final()]));
    }

    const decryptedBuffer = fs.readFileSync(tmpOut);
    return new NextResponse(decryptedBuffer, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(outName)}`,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Native decryption failed";
    return NextResponse.json({ error: message }, { status: 400 });
  } finally {
    if (tmpIn && fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn);
    if (tmpOut && fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
  }
}

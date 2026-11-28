import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const NATIVE_BIN = path.resolve(__dirname, "..", "..", "native-crypto", "target", "release", "denc");

const MAGIC = Buffer.from("DENC", "utf8");
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;
const INFO = Buffer.from("drive-cloud-storage-v1", "utf8");

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return Buffer.from(crypto.hkdfSync("sha256", passphrase, salt, INFO, 32));
}

export function encryptBuffer(plain: Buffer, passphrase: string): Buffer {
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const key = deriveKey(passphrase, salt);

  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const authTag = cipher.getAuthTag();

  // Web Crypto AES-GCM appends authTag at the end of ciphertext, so match that exact layout
  return Buffer.concat([MAGIC, salt, iv, encrypted, authTag]);
}

export function decryptBuffer(payload: Buffer, passphrase: string): Buffer {
  const minLen = MAGIC.length + SALT_LEN + IV_LEN + TAG_LEN;
  if (payload.length < minLen || !payload.subarray(0, 4).equals(MAGIC)) {
    throw new Error("Invalid encrypted file format (expected DENC header).");
  }

  const saltStart = MAGIC.length;
  const ivStart = saltStart + SALT_LEN;
  const dataStart = ivStart + IV_LEN;
  const tagStart = payload.length - TAG_LEN;

  const salt = payload.subarray(saltStart, ivStart);
  const iv = payload.subarray(ivStart, dataStart);
  const cipherText = payload.subarray(dataStart, tagStart);
  const authTag = payload.subarray(tagStart);

  const key = deriveKey(passphrase, salt);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);

  return Buffer.concat([decipher.update(cipherText), decipher.final()]);
}

export async function decryptFileNative(
  inputPath: string,
  outputPath: string,
  passphrase: string
): Promise<"rust" | "node"> {
  if (fs.existsSync(NATIVE_BIN)) {
    await execFileAsync(NATIVE_BIN, ["decrypt", inputPath, outputPath, passphrase]);
    return "rust";
  }
  const encrypted = fs.readFileSync(inputPath);
  const decrypted = decryptBuffer(encrypted, passphrase);
  fs.writeFileSync(outputPath, decrypted);
  return "node";
}

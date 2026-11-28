const MAGIC = new TextEncoder().encode("DENC");
const SALT_LEN = 16;
const IV_LEN = 12;
const INFO = new TextEncoder().encode("drive-cloud-storage-v1");

async function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "HKDF",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      salt: salt as BufferSource,
      info: INFO,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptFileClient(
  file: File,
  passphrase: string
): Promise<{ blob: Blob; encryptedName: string }> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LEN));
  const iv = crypto.getRandomValues(new Uint8Array(IV_LEN));
  const key = await deriveKey(passphrase, salt);

  const plainBuffer = await file.arrayBuffer();
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    plainBuffer
  );

  const combined = new Uint8Array(
    MAGIC.length + SALT_LEN + IV_LEN + cipherBuffer.byteLength
  );
  combined.set(MAGIC, 0);
  combined.set(salt, MAGIC.length);
  combined.set(iv, MAGIC.length + SALT_LEN);
  combined.set(new Uint8Array(cipherBuffer), MAGIC.length + SALT_LEN + IV_LEN);

  return {
    blob: new Blob([combined], { type: "application/octet-stream" }),
    encryptedName: file.name.endsWith(".enc") ? file.name : `${file.name}.enc`,
  };
}

export async function decryptBufferClient(
  encryptedBuffer: ArrayBuffer,
  passphrase: string
): Promise<ArrayBuffer> {
  const bytes = new Uint8Array(encryptedBuffer);
  if (bytes.length < MAGIC.length + SALT_LEN + IV_LEN + 16) {
    throw new Error("File is too short to be a valid encrypted archive.");
  }

  for (let i = 0; i < MAGIC.length; i++) {
    if (bytes[i] !== MAGIC[i]) {
      throw new Error("Invalid encrypted file header (expected DENC format).");
    }
  }

  const salt = bytes.slice(MAGIC.length, MAGIC.length + SALT_LEN);
  const iv = bytes.slice(MAGIC.length + SALT_LEN, MAGIC.length + SALT_LEN + IV_LEN);
  const cipherText = bytes.slice(MAGIC.length + SALT_LEN + IV_LEN);

  const key = await deriveKey(passphrase, salt);
  try {
    return await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      cipherText as BufferSource
    );
  } catch {
    throw new Error("Decryption failed: incorrect passphrase or corrupted file.");
  }
}

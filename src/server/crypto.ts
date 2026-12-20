/**
 * Chiffrement au repos des clés API personnelles (BYOK) — AES-256-GCM.
 * Clé dérivée de APP_SECRET (ou, à défaut, d'un secret serveur existant).
 * Format stocké : "v1:<iv base64>:<tag base64>:<ciphertext base64>"
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const CIPHER = "aes-256-gcm";
const IV_BYTES = 12;
const VERSION = "v1";
const KEY_CONTEXT = "luna-ai:openrouter-byok:v1";

function resolveAppSecret(): string | null {
  const secret = process.env.APP_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  return secret && secret.length >= 16 ? secret : null;
}

function deriveKey(): Buffer {
  const secret = resolveAppSecret();
  if (!secret) throw new Error("Secret de chiffrement indisponible.");
  return createHash("sha256").update(`${KEY_CONTEXT}:${secret}`, "utf8").digest();
}

export function isCryptoConfigured(): boolean {
  return resolveAppSecret() !== null;
}

export function encryptSecret(plaintext: string): string | null {
  try {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(CIPHER, deriveKey(), iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [VERSION, iv.toString("base64"), tag.toString("base64"), encrypted.toString("base64")].join(":");
  } catch (error) {
    console.error("[Luna AI] Échec du chiffrement :", error instanceof Error ? error.message : error);
    return null;
  }
}

export function decryptSecret(payload: string): string | null {
  try {
    const parts = payload.split(":");
    if (parts.length !== 4 || parts[0] !== VERSION) return null;
    const [, ivB64, tagB64, dataB64] = parts;
    const decipher = createDecipheriv(CIPHER, deriveKey(), Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function keyHint(secret: string): string {
  return `sk-or-v1-…${secret.slice(-4)}`;
}

/**
 * Fournisseurs IA personnels (BYOK) — stockage et chiffrement côté serveur.
 *
 * Les clés API sont chiffrées en AES-256-GCM avant d'être enregistrées dans
 * le JSONB `profiles.preferences` (champ réservé `aiProviders`) et ne sont
 * jamais renvoyées au client : seule une fin masquée (`keyHint`) est exposée.
 *
 * Le secret de chiffrement provient de `LUNA_PROVIDER_ENCRYPTION_KEY` s'il est
 * défini, sinon d'une clé dérivée d'un secret serveur déjà présent
 * (`DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` ou `LOVABLE_API_KEY`).
 */
import {
  USER_PROVIDERS,
  USER_PROVIDER_IDS,
  isUserProviderId,
  parseByokModelId,
  type UserProviderDefinition,
  type UserProviderId,
  type UserProviderPublic,
} from "@/lib/ai-providers";
import { readRawPreferences } from "@/server/preferences";
import { sqlDb as supabaseAdmin } from "@/integrations/neon/query-adapter";

const PREF_KEY = "aiProviders";
const CIPHER_PREFIX = "v1";

export class UserProviderError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "UserProviderError";
    this.status = status;
  }
}

interface StoredProvider {
  /** Clé chiffrée `v1.<iv base64>.<ciphertext base64>`. */
  key: string;
  hint: string;
  model: string;
  addedAt: string;
  verified: boolean;
}

type StoredMap = Partial<Record<UserProviderId, StoredProvider>>;

/* ------------------------------------------------------------------ */
/* Chiffrement (Web Crypto : compatible Workers et Node)               */
/* ------------------------------------------------------------------ */

function encryptionSecret(): string {
  const configured = [
    process.env.LUNA_PROVIDER_ENCRYPTION_KEY,
    process.env.LUNA_ENCRYPTION_KEY,
  ]
    .map((value) => value?.trim())
    .find(Boolean);
  if (configured) return configured;
  const fallback = [
    process.env.DATABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    process.env.LOVABLE_API_KEY,
  ]
    .map((value) => value?.trim())
    .find(Boolean);
  if (!fallback) {
    throw new UserProviderError(
      503,
      "Le chiffrement des clés n'est pas configuré sur ce serveur.",
    );
  }
  return `luna-fallback:${fallback}`;
}

async function encryptionKey(): Promise<CryptoKey> {
  const material = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`luna-user-provider-keys:v1:${encryptionSecret()}`),
  );
  return crypto.subtle.importKey("raw", material, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function encryptProviderKey(plain: string): Promise<string> {
  const key = await encryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plain),
  );
  return `${CIPHER_PREFIX}.${toBase64(iv)}.${toBase64(new Uint8Array(cipher))}`;
}

export async function decryptProviderKey(ciphertext: string): Promise<string> {
  const [version, ivEncoded, dataEncoded] = ciphertext.split(".");
  if (version !== CIPHER_PREFIX || !ivEncoded || !dataEncoded) {
    throw new UserProviderError(
      503,
      "La clé enregistrée est illisible. Supprime puis ajoute à nouveau le fournisseur.",
    );
  }
  try {
    const key = await encryptionKey();
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(ivEncoded) },
      key,
      fromBase64(dataEncoded),
    );
    return new TextDecoder().decode(plain);
  } catch (error) {
    if (error instanceof UserProviderError) throw error;
    throw new UserProviderError(
      503,
      "Impossible de déchiffrer la clé enregistrée. Supprime puis ajoute à nouveau le fournisseur.",
    );
  }
}

/** Fin masquée de la clé, ex. « ••••••••a1b2 ». */
export function providerKeyHint(plain: string): string {
  return `••••••••${plain.slice(-4)}`;
}

/* ------------------------------------------------------------------ */
/* Lecture / écriture dans le JSONB preferences                        */
/* ------------------------------------------------------------------ */

function readStoredMap(raw: unknown): StoredMap {
  const prefs = readRawPreferences(raw);
  const value = prefs[PREF_KEY];
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const map: StoredMap = {};
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!isUserProviderId(id)) continue;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    if (
      typeof record.key !== "string" ||
      typeof record.hint !== "string" ||
      typeof record.model !== "string" ||
      typeof record.addedAt !== "string"
    ) {
      continue;
    }
    map[id] = {
      key: record.key,
      hint: record.hint,
      model: record.model,
      addedAt: record.addedAt,
      verified: record.verified === true,
    };
  }
  return map;
}

/** Liste publique (sans clé) des fournisseurs configurés du compte. */
export function listUserProviders(raw: unknown): UserProviderPublic[] {
  const map = readStoredMap(raw);
  const providers: UserProviderPublic[] = [];
  for (const id of USER_PROVIDER_IDS) {
    const stored = map[id];
    if (!stored) continue;
    providers.push({
      provider: id,
      model: stored.model,
      keyHint: stored.hint,
      addedAt: stored.addedAt,
      verified: stored.verified,
    });
  }
  return providers;
}

export interface SaveUserProviderResult {
  preferences: Record<string, unknown>;
  provider: UserProviderPublic;
  verified: boolean;
  /** Détail si la vérification de la clé n'a pas pu aboutir. */
  verificationDetail?: string;
}

/**
 * Vérifie une clé auprès du fournisseur (GET /models, sans jamais journaliser
 * la clé). Un refus 401/403 est bloquant ; une indisponibilité réseau ou une
 * autre réponse laisse la clé « non vérifiée » mais enregistrable.
 */
export async function verifyProviderKey(
  def: UserProviderDefinition,
  apiKey: string,
): Promise<{ verified: boolean; detail?: string }> {
  let response: Response;
  try {
    response = await fetch(`${def.baseUrl}/models`, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return { verified: false, detail: "Vérification impossible (réseau)." };
  }
  if (response.ok) return { verified: true };
  if (response.status === 401 || response.status === 403) {
    throw new UserProviderError(
      400,
      `Clé refusée par ${def.label} (${response.status}). Vérifie-la et réessaie.`,
    );
  }
  return {
    verified: false,
    detail: `${def.label} a répondu ${response.status} lors de la vérification.`,
  };
}

export interface SaveUserProviderInput {
  provider: UserProviderId;
  model: string;
  /** Absente ou vide : conserve la clé déjà enregistrée pour ce fournisseur. */
  apiKey?: string;
}

export async function saveUserProvider(
  raw: unknown,
  input: SaveUserProviderInput,
  verify: typeof verifyProviderKey = verifyProviderKey,
): Promise<SaveUserProviderResult> {
  const def = USER_PROVIDERS[input.provider];
  const map = readStoredMap(raw);
  const existing = map[input.provider];
  const apiKey = input.apiKey?.trim() ?? "";
  let encrypted = existing?.key ?? "";
  let hint = existing?.hint ?? "";
  let verified = existing?.verified ?? false;
  let verificationDetail: string | undefined;

  if (apiKey) {
    const outcome = await verify(def, apiKey);
    verified = outcome.verified;
    verificationDetail = outcome.detail;
    encrypted = await encryptProviderKey(apiKey);
    hint = providerKeyHint(apiKey);
  } else if (!encrypted) {
    throw new UserProviderError(
      400,
      `Ajoute une clé API ${def.label} pour enregistrer ce fournisseur.`,
    );
  }

  const addedAt = existing?.addedAt ?? new Date().toISOString();
  map[input.provider] = {
    key: encrypted,
    hint,
    model: input.model,
    addedAt,
    verified,
  };
  const preferences = { ...readRawPreferences(raw), [PREF_KEY]: map };
  return {
    preferences,
    provider: {
      provider: input.provider,
      model: input.model,
      keyHint: hint,
      addedAt,
      verified,
    },
    verified,
    ...(verificationDetail ? { verificationDetail } : {}),
  };
}

export function removeUserProvider(
  raw: unknown,
  provider: UserProviderId,
): { preferences: Record<string, unknown>; resetModel: boolean } {
  const map = readStoredMap(raw);
  delete map[provider];
  const preferences: Record<string, unknown> = {
    ...readRawPreferences(raw),
    [PREF_KEY]: map,
  };
  let resetModel = false;
  if (
    typeof preferences.builtinModel === "string" &&
    parseByokModelId(preferences.builtinModel)?.provider === provider
  ) {
    delete preferences.builtinModel;
    resetModel = true;
  }
  return { preferences, resetModel };
}

/** Clé déchiffrée d'un fournisseur pour un utilisateur (null si absente). */
export async function getUserProviderKey(
  userId: string,
  provider: UserProviderId,
): Promise<string | null> {
  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("preferences")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) return null;
  const stored = readStoredMap((data as { preferences?: unknown }).preferences)[
    provider
  ];
  if (!stored) return null;
  return decryptProviderKey(stored.key);
}

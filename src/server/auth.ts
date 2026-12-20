/**
 * Authentification côté serveur : vérifie la session Clerk puis charge le
 * profil Luna associé. Neon Postgres stocke les données applicatives.
 */
import { auth, clerkClient, type User as ClerkUser } from "@clerk/tanstack-react-start/server";
import { sqlDb as supabaseAdmin } from "@/integrations/neon/query-adapter";

export interface LunaUser {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  email: string | null;
  bio: string | null;
  avatarColor: string | null;
  preferences: unknown;
  openrouterKeyEnc: string | null;
  openrouterKeyHint: string | null;
  openrouterModel: string | null;
  openrouterVerifiedAt: string | null;
  createdAt: string;
}

export interface AuthenticatedUser {
  user: LunaUser;
  clerkUserId: string;
}

type ProfileRow = {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  email: string | null;
  bio: string | null;
  avatar_color: string | null;
  preferences: unknown;
  openrouter_key_enc: string | null;
  openrouter_key_hint: string | null;
  openrouter_model: string | null;
  openrouter_verified_at: string | Date | null;
  created_at: string | Date;
};

function toIso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : value;
}

export function rowToUser(row: ProfileRow): LunaUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    email: row.email,
    bio: row.bio,
    avatarColor: row.avatar_color,
    preferences: row.preferences,
    openrouterKeyEnc: row.openrouter_key_enc,
    openrouterKeyHint: row.openrouter_key_hint,
    openrouterModel: row.openrouter_model,
    openrouterVerifiedAt: row.openrouter_verified_at ? toIso(row.openrouter_verified_at) : null,
    createdAt: toIso(row.created_at),
  };
}

export async function loadUser(userId: string): Promise<LunaUser | null> {
  const { data } = await supabaseAdmin.from("profiles").select("*").eq("id", userId).maybeSingle();
  return data ? rowToUser(data as ProfileRow) : null;
}

/** Profil de secours si le déclencheur d'inscription n'a pas encore tourné. */
async function ensureProfile(id: string, email: string | null, meta: Record<string, unknown>): Promise<LunaUser | null> {
  const raw = String(meta.pseudo ?? meta.full_name ?? meta.name ?? (email ?? "builder").split("@")[0]);
  const base = (raw.replace(/[^A-Za-z0-9_]/g, "") || "Builder").slice(0, 18);
  const username = `${base.length < 3 ? "Builder" + base : base}${Math.floor(Math.random() * 9000 + 1000)}`;
  await supabaseAdmin.from("profiles").upsert(
    { id, username, email, display_name: (meta.full_name as string) ?? null, avatar_url: (meta.avatar_url as string) ?? null, avatar_color: "violet" },
    { onConflict: "id", ignoreDuplicates: true }
  );
  return loadUser(id);
}

function clerkEmail(user: ClerkUser): string | null {
  return (
    user.emailAddresses.find((entry) => entry.id === user.primaryEmailAddressId)?.emailAddress ??
    user.emailAddresses[0]?.emailAddress ??
    null
  );
}

function clerkDisplayName(user: ClerkUser): string | null {
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ").trim();
  return name || user.username || null;
}

export async function getAuthenticatedUser(request: Request): Promise<AuthenticatedUser | null> {
  void request;
  const session = await auth();
  if (!session.isAuthenticated || !session.userId) return null;

  const clerkUser = await clerkClient().users.getUser(session.userId);
  const email = clerkEmail(clerkUser);
  const user =
    (await loadUser(clerkUser.id)) ??
    (await ensureProfile(clerkUser.id, email, {
      pseudo: clerkUser.username,
      full_name: clerkDisplayName(clerkUser),
      avatar_url: clerkUser.imageUrl,
    }));

  return user ? { user, clerkUserId: clerkUser.id } : null;
}

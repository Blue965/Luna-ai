/**
 * Authentification côté serveur : vérifie la session Clerk puis charge le
 * profil Luna associé. Supabase reste la base de données applicative.
 */
import { auth, clerkClient, type User as ClerkUser } from "@clerk/tanstack-react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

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
  openrouter_verified_at: string | null;
  created_at: string;
};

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
    openrouterVerifiedAt: row.openrouter_verified_at,
    createdAt: row.created_at,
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

function mappedSupabaseUserId(user: ClerkUser): string | null {
  const value = user.privateMetadata.supabaseUserId;
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
    ? value
    : null;
}

async function findSupabaseUserByEmail(email: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw error;
  const normalized = email.trim().toLowerCase();
  return data.users.find((user) => user.email?.toLowerCase() === normalized)?.id ?? null;
}

async function createSupabaseIdentity(user: ClerkUser, email: string | null): Promise<string> {
  const identityEmail =
    email ??
    `clerk-${user.id.replace(/[^a-z0-9]/gi, "").slice(0, 24).toLowerCase()}@luna.invalid`;
  const password = `clerk_${crypto.randomUUID()}_${crypto.randomUUID()}`;
  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email: identityEmail,
    password,
    email_confirm: true,
    user_metadata: {
      pseudo: user.username ?? null,
      full_name: clerkDisplayName(user),
      avatar_url: user.imageUrl,
    },
  });
  if (error || !data.user) throw error ?? new Error("Impossible de créer l'identité Supabase.");
  return data.user.id;
}

async function saveSupabaseUserMapping(user: ClerkUser, supabaseUserId: string): Promise<void> {
  await clerkClient().users.updateUserMetadata(user.id, {
    privateMetadata: {
      ...user.privateMetadata,
      supabaseUserId,
    },
  });
}

async function resolveSupabaseUserId(user: ClerkUser): Promise<string> {
  const mappedId = mappedSupabaseUserId(user);
  if (mappedId) {
    const { data, error } = await supabaseAdmin.auth.admin.getUserById(mappedId);
    if (!error && data.user) return mappedId;
  }

  const email = clerkEmail(user);
  const existingId = email ? await findSupabaseUserByEmail(email) : null;
  const supabaseUserId = existingId ?? (await createSupabaseIdentity(user, email));
  await saveSupabaseUserMapping(user, supabaseUserId);
  return supabaseUserId;
}

export async function getAuthenticatedUser(request: Request): Promise<AuthenticatedUser | null> {
  void request;
  const session = await auth();
  if (!session.isAuthenticated || !session.userId) return null;

  const clerkUser = await clerkClient().users.getUser(session.userId);
  const supabaseUserId = await resolveSupabaseUserId(clerkUser);
  const email = clerkEmail(clerkUser);
  const user =
    (await loadUser(supabaseUserId)) ??
    (await ensureProfile(supabaseUserId, email, {
      pseudo: clerkUser.username,
      full_name: clerkDisplayName(clerkUser),
      avatar_url: clerkUser.imageUrl,
    }));

  return user ? { user, clerkUserId: clerkUser.id } : null;
}

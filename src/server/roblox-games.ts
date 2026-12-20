/**
 * Client de l'API publique Roblox (lecture seule, sans authentification).
 *
 * Utilisé par l'outil « lister_jeux_roblox » du chat Luna : retrouver le
 * compte d'un développeur à partir de son pseudo Roblox et lister ses jeux
 * publics (visites, joueurs en ligne, date de mise à jour, icône).
 *
 * Ces endpoints publics ne nécessitent aucune clé :
 *   - users.roblox.com   → résolution pseudo → userId
 *   - games.roblox.com   → jeux publics d'un userId
 *   - thumbnails.roblox.com → icônes de jeux
 */
import type { RobloxGameView } from "@/lib/types";

const ROBLOX_TIMEOUT_MS = 10_000;

export interface RobloxUserLookup {
  userId: number;
  username: string;
  displayName: string;
}

/** Résout un pseudo Roblox en userId (null si le pseudo n'existe pas). */
export async function resolveRobloxUser(username: string): Promise<RobloxUserLookup | null> {
  let response: Response;
  try {
    response = await fetch("https://users.roblox.com/v1/usernames/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usernames: [username], excludeBannedUsers: false }),
      signal: AbortSignal.timeout(ROBLOX_TIMEOUT_MS),
      
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;

  const data = (await response.json().catch(() => null)) as
    | { data?: Array<{ id: number; name: string; displayName: string }> }
    | null;
  const found = data?.data?.[0];
  if (!found || typeof found.id !== "number") return null;
  return { userId: found.id, username: found.name, displayName: found.displayName ?? found.name };
}

interface RobloxGameV2Entry {
  id: number; // universeId
  name: string;
  rootPlace?: { id: number; type?: string };
  playing?: number;
  placeVisits?: number;
  updated?: string;
}

/** Liste les jeux publics d'un utilisateur (triés par popularité côté Roblox). */
export async function listUserPublicGames(userId: number, max = 10): Promise<RobloxGameView[]> {
  let response: Response;
  try {
    response = await fetch(
      `https://games.roblox.com/v2/users/${userId}/games?accessFilter=Public&limit=50&sortOrder=Desc`,
      { signal: AbortSignal.timeout(ROBLOX_TIMEOUT_MS) }
    );
  } catch {
    return [];
  }
  if (!response.ok) return [];

  const data = (await response.json().catch(() => null)) as { data?: RobloxGameV2Entry[] } | null;
  const entries = (data?.data ?? [])
    .filter((g) => g && typeof g.id === "number" && typeof g.name === "string")
    .slice(0, max);

  const games: RobloxGameView[] = entries.map((g) => ({
    universeId: g.id,
    placeId: g.rootPlace?.id ?? 0,
    name: g.name,
    playing: typeof g.playing === "number" ? g.playing : null,
    visits: typeof g.placeVisits === "number" ? g.placeVisits : null,
    updated: typeof g.updated === "string" ? g.updated : null,
    iconUrl: null,
  }));

  return games;
}

/** Récupère les icônes des jeux (best effort — jamais bloquant). */
export async function attachGameIcons(games: RobloxGameView[]): Promise<void> {
  const universeIds = games.filter((g) => g.universeId > 0).map((g) => g.universeId);
  if (universeIds.length === 0) return;

  try {
    const response = await fetch(
      `https://thumbnails.roblox.com/v1/games/icons?universeIds=${universeIds.join(",")}&returnPolicy=PlaceHolder&size=256x256&format=Png`,
      { signal: AbortSignal.timeout(ROBLOX_TIMEOUT_MS) }
    );
    if (!response.ok) return;
    const data = (await response.json()) as { data?: Array<{ targetId: number; imageUrl: string }> } | null;
    if (!data?.data) return;
    const byUniverse = new Map(data.data.map((i) => [i.targetId, i.imageUrl]));
    for (const game of games) {
      const url = byUniverse.get(game.universeId);
      if (url) game.iconUrl = url;
    }
  } catch {
    // Icônes optionnelles : on ignore silencieusement.
  }
}

/** Formatage compact d'un nombre (1 234 567 → "1,2 M"). */
export function formatCompactNumber(value: number | null): string {
  if (value === null) return "—";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(".", ",")} M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(".", ",")} k`;
  return String(value);
}

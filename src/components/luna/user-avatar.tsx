
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { AvatarColor } from "@/lib/validation";

interface UserAvatarProps {
  username: string;
  avatarUrl?: string | null;
  /** Couleur d'avatar personnalisée (comptes email) — initiales colorées. */
  avatarColor?: string | null;
  size?: number;
  className?: string;
}

/** Dégradés par couleur d'avatar — bordure + fond cohérents avec le thème. */
const COLOR_STYLES: Record<AvatarColor, string> = {
  violet: "border-violet-500/40 bg-gradient-to-br from-violet-600/40 to-violet-900/30 text-violet-200",
  sky: "border-sky-500/40 bg-gradient-to-br from-sky-600/40 to-sky-900/30 text-sky-200",
  emerald: "border-emerald-500/40 bg-gradient-to-br from-emerald-600/40 to-emerald-900/30 text-emerald-200",
  amber: "border-amber-500/40 bg-gradient-to-br from-amber-600/40 to-amber-900/30 text-amber-200",
  rose: "border-rose-500/40 bg-gradient-to-br from-rose-600/40 to-rose-900/30 text-rose-200",
  cyan: "border-cyan-500/40 bg-gradient-to-br from-cyan-600/40 to-cyan-900/30 text-cyan-200",
};

const DEFAULT_STYLE = COLOR_STYLES.violet;

/** Avatar utilisateur : image Roblox si disponible, initiales colorées sinon. */
export function UserAvatar({ username, avatarUrl, avatarColor, size = 36, className }: UserAvatarProps) {
  const [failed, setFailed] = useState(false);
  const initials = username.slice(0, 2).toUpperCase();

  if (avatarUrl && !failed) {
    return (
      <span
        className={cn("relative inline-flex shrink-0 overflow-hidden rounded-full border border-zinc-700/70 bg-zinc-900", className)}
        style={{ width: size, height: size }}
      >
        <img
          src={avatarUrl}
          alt={`Avatar de ${username}`}
          className="absolute inset-0 h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      </span>
    );
  }

  const colorStyle =
    avatarColor && avatarColor in COLOR_STYLES
      ? COLOR_STYLES[avatarColor as AvatarColor]
      : DEFAULT_STYLE;

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full border font-semibold",
        colorStyle,
        className
      )}
      style={{ width: size, height: size, fontSize: Math.max(11, size * 0.34) }}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}

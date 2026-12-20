import { cn } from "@/lib/utils";
import { LUNA_MOON_PATH, LUNA_STAR_PATH } from "@/lib/luna-logo-shapes";

/**
 * Logo Luna AI : croissant de lune + étoile créative.
 * SVG inline pour éviter toute dépendance réseau.
 */
export function LunaMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("h-6 w-6", className)}
      aria-hidden="true"
    >
      <path d={LUNA_MOON_PATH} className="fill-logo-moon" />
      <path d={LUNA_STAR_PATH} className="fill-logo-star" />
    </svg>
  );
}

export function LunaLogo({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 select-none", className)}>
      <LunaMark className={markClassName} />
      <span className="font-semibold tracking-normal text-foreground">
        Luna<span className="text-logo-star"> AI</span>
      </span>
    </span>
  );
}

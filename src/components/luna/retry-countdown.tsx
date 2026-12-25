import { Timer } from "lucide-react";
import { cn } from "@/lib/utils";

/** Décompte visible avant d'autoriser une nouvelle tentative IA après un échec. */
export function RetryCountdown({
  active,
  seconds,
  className,
}: {
  active: boolean;
  seconds: number;
  className?: string;
}) {
  if (!active) return null;
  return (
    <p
      className={cn(
        "flex items-center gap-1.5 text-[12px] font-medium text-amber-300",
        className,
      )}
      role="status"
      aria-live="polite"
    >
      <Timer size={13} aria-hidden="true" />
      Nouvelle tentative IA possible dans {seconds} s
    </p>
  );
}

import { Coins } from "lucide-react";
import { formatCreditNumber, type CreditsStatus } from "@/lib/credits";
import { cn } from "@/lib/utils";

/** Badge compact du solde quotidien de crédits IA. */
export function CreditsPill({
  credits,
  className,
  compact = false,
}: {
  credits: CreditsStatus;
  className?: string;
  compact?: boolean;
}) {
  const low = credits.remaining <= Math.max(500, Math.round(credits.limit * 0.1));
  const resetTime = new Date(credits.resetsAt).toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Paris",
  });
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium tabular-nums",
        low
          ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
          : "border-zinc-700/80 bg-zinc-900/70 text-zinc-300",
        className,
      )}
      title={`${formatCreditNumber(credits.used)} / ${formatCreditNumber(credits.limit)} crédits utilisés aujourd'hui · réinitialisation à minuit (${resetTime} heure de Paris)`}
      aria-label={`${formatCreditNumber(credits.remaining)} crédits restants sur ${formatCreditNumber(credits.limit)} aujourd'hui`}
    >
      <Coins size={12} aria-hidden="true" />
      <span>
        {compact
          ? `${formatCreditNumber(credits.remaining)} crédits`
          : `${formatCreditNumber(credits.remaining)} / ${formatCreditNumber(credits.limit)} crédits`}
      </span>
    </span>
  );
}

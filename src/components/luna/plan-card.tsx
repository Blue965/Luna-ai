
/**
 * PlanCard — le « plan de match » proposé par Luna dans le chat.
 *
 * - proposed  : boutons « Accepter le plan » / « Demander des changements ».
 * - accepted  : étapes mises à jour en direct (en cours / terminées / échouées).
 * - completed / refused / cancelled : état figé avec bilan visuel.
 */
import { useState } from "react";
import {
  Circle,
  CircleCheck,
  CircleX,
  ClipboardList,
  Loader2,
  MessageSquareOff,
  RotateCcw,
  Send,
  SquareCheckBig,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { ActionPlanView, PlanStep, PlanStepStatus } from "@/lib/types";

const STATUS_BADGE: Record<ActionPlanView["status"], { label: string; className: string }> = {
  proposed: { label: "En attente d'acceptation", className: "border-violet-500/40 bg-violet-500/10 text-violet-300" },
  accepted: { label: "Exécution en cours", className: "border-amber-500/40 bg-amber-500/10 text-amber-300" },
  refused: { label: "Refusé", className: "border-zinc-700 bg-zinc-800/60 text-zinc-400" },
  completed: { label: "Terminé", className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" },
  cancelled: { label: "Annulé", className: "border-zinc-700 bg-zinc-800/60 text-zinc-500" },
};

function StepIcon({ status, spinning = false }: { status: PlanStepStatus; spinning?: boolean }) {
  switch (status) {
    case "en_cours":
      return <Loader2 className={cn("h-4 w-4 shrink-0 text-violet-400", spinning && "animate-spin")} aria-hidden="true" />;
    case "terminee":
      return <CircleCheck className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />;
    case "echouee":
      return <CircleX className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />;
    default:
      return <Circle className="h-4 w-4 shrink-0 text-zinc-600" aria-hidden="true" />;
  }
}

export interface PlanCardProps {
  plan: ActionPlanView;
  /** Vrai pendant le tour d'exécution (réponse du serveur en attente). */
  executing?: boolean;
  onAccept?: () => void;
  /** Refus avec un commentaire facultatif. */
  onRefuse?: (feedback: string) => void;
  disabled?: boolean;
}

export function PlanCard({ plan, executing = false, onAccept, onRefuse, disabled = false }: PlanCardProps) {
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedback, setFeedback] = useState("");

  const steps: PlanStep[] = plan.steps;
  const done = steps.filter((s) => s.status === "terminee" || s.status === "echouee").length;
  const badge = STATUS_BADGE[plan.status];
  const actionable = plan.status === "proposed" && !!onAccept && !disabled && !executing;

  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border",
        plan.status === "proposed"
          ? "border-violet-500/30 bg-violet-500/[0.04]"
          : "border-zinc-800 bg-zinc-925"
      )}
      aria-label={`Plan d'action : ${plan.title}`}
    >
      {/* En-tête */}
      <div className="flex items-center gap-2.5 border-b border-zinc-800/80 px-4 py-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-violet-500/30 bg-violet-500/10">
          <ClipboardList className="h-3.5 w-3.5 text-violet-300" aria-hidden="true" />
        </span>
        <p className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-zinc-100">{plan.title}</p>
        <span className={cn("shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium", badge.className)}>
          {plan.status === "accepted" && executing ? "Exécution…" : badge.label}
        </span>
      </div>

      {/* Étapes */}
      <ol className="space-y-1 px-4 py-3">
        {steps.map((step, index) => (
          <li key={index} className="flex items-start gap-2.5 rounded-md px-1 py-1.5">
            <span className="mt-0.5">
              <StepIcon status={step.status} spinning={executing} />
            </span>
            <div className="min-w-0">
              <p
                className={cn(
                  "text-[13px] leading-snug",
                  step.status === "terminee" ? "text-zinc-500 line-through decoration-zinc-600" : "text-zinc-200"
                )}
              >
                <span className="mr-1.5 font-mono text-[11px] text-zinc-600">{index + 1}.</span>
                {step.description}
              </p>
              {step.note ? (
                <p className="mt-0.5 pl-6 text-[12px] leading-snug text-zinc-500">{step.note}</p>
              ) : null}
            </div>
          </li>
        ))}
        {steps.length === 0 ? <li className="px-1 text-[13px] text-zinc-500">Aucune étape.</li> : null}
      </ol>

      {/* Pied : actions ou progression */}
      {actionable ? (
        <div className="border-t border-zinc-800/80 bg-zinc-950/40 px-4 py-3">
          {feedbackOpen ? (
            <div className="space-y-2">
              <Textarea
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                placeholder="Qu'est-ce qui ne te convient pas dans ce plan ? (facultatif)"
                className="min-h-16 resize-none border-zinc-800 bg-zinc-950/70 text-[13px] placeholder:text-zinc-600 focus-visible:ring-violet-500/50"
                maxLength={2000}
                aria-label="Commentaire sur le plan"
              />
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    onRefuse?.(feedback.trim());
                    setFeedbackOpen(false);
                  }}
                  className="h-8 gap-1.5 bg-violet-600 text-[12.5px] text-white hover:bg-violet-500"
                >
                  <Send className="h-3.5 w-3.5" />
                  Envoyer mon avis
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setFeedbackOpen(false)}
                  className="h-8 text-[12.5px] text-zinc-400 hover:text-zinc-200"
                >
                  Annuler
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                onClick={onAccept}
                disabled={disabled}
                className="h-8 gap-1.5 bg-violet-600 text-[12.5px] font-medium text-white hover:bg-violet-500"
                aria-label="Accepter le plan de Luna"
              >
                <SquareCheckBig className="h-3.5 w-3.5" />
                Accepter le plan
              </Button>
              {onRefuse ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setFeedbackOpen(true)}
                  disabled={disabled}
                  className="h-8 gap-1.5 border-zinc-700 text-[12.5px] text-zinc-300 hover:bg-zinc-800"
                  aria-label="Demander des changements sur le plan"
                >
                  <MessageSquareOff className="h-3.5 w-3.5" />
                  Demander des changements
                </Button>
              ) : null}
            </div>
          )}
        </div>
      ) : plan.status === "accepted" || plan.status === "completed" ? (
        <div className="flex items-center gap-2 border-t border-zinc-800/80 bg-zinc-950/40 px-4 py-2.5">
          {plan.status === "accepted" && executing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-400" aria-hidden="true" />
          ) : (
            <RotateCcw className={cn("h-3.5 w-3.5", plan.status === "completed" ? "text-emerald-400" : "text-zinc-500")} aria-hidden="true" />
          )}
          <p className="text-[12px] text-zinc-400">
            {done}/{steps.length} étape(s) traitée(s)
            {plan.status === "completed"
              ? " — plan terminé"
              : executing
                ? " — Luna travaille…"
                : " — exécution interrompue, redemande un plan pour reprendre"}
          </p>
        </div>
      ) : null}
    </div>
  );
}

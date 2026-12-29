export const THINKING_MODES = ["standard", "balanced", "thinking"] as const;
export type ThinkingMode = (typeof THINKING_MODES)[number];

export function readThinkingMode(value: string | null): ThinkingMode {
  return value === "balanced" || value === "thinking" ? value : "standard";
}

/** Acceptance comes only from the authenticated plan handler, never user text. */
export function needsPlanProposal(message: string, acceptedPlan: boolean): boolean {
  if (acceptedPlan) return false;
  const normalized = message.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  // Une demande d'analyse/lecture seule (audit, diagnostic, recherche) ne doit
  // pas être bloquée par un plan : Luna inspecte d'abord, puis propose un plan
  // seulement si une correction ou création est demandée.
  const readOnly =
    /\b(audit\w*|analys\w*|diagnostic\w*|inspect\w*|explor\w*|montre\w*|affiche\w*|explique\w*|pourquoi|verifi\w*|cherch\w*|trouv\w*|resume\w*|bilan|lister|liste)\b/i.test(
      normalized,
    );
  const mutating =
    /\b(plan|cre\w*|ajout\w*|implement\w*|ecri\w*|corrig\w*|modifi\w*|construi\w*|supprim\w*|remplac\w*|installe\w*|genere\w*|generer|modelise\w*|dessine\w*|fais|systeme|fonctionnalite|rbxlx?)\b/i.test(
      normalized,
    );
  if (readOnly && !mutating) return false;
  return mutating || /\bscript\w*\b/i.test(normalized);
}

export function reasoningEffort(mode: ThinkingMode): "low" | "medium" | "high" {
  return ({ standard: "low", balanced: "medium", thinking: "high" } as const)[mode];
}

export const THINKING_GUIDE = `\n\nMode Thinking actif : examine les contraintes, les dépendances, les cas limites et la sécurité avant chaque décision. Vérifie la cohérence des résultats d'outils avant de continuer. Fournis uniquement la réponse utile et un bilan des vérifications, jamais ton raisonnement interne. Respecte le format de sortie et l'acceptation obligatoire du plan.`;

export type ThinkingMode = "standard" | "thinking";

/** Acceptance comes only from the authenticated plan handler, never user text. */
export function needsPlanProposal(message: string, acceptedPlan: boolean): boolean {
  if (acceptedPlan) return false;
  const normalized = message.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return /\b(plan|cre\w*|ajout\w*|implement\w*|ecri\w*|corrige\w*|construi\w*|systeme|script\w*|fonctionnalite|rbxlx?)\b/i.test(normalized);
}

export function reasoningEffort(mode: ThinkingMode): "low" | "high" {
  return mode === "thinking" ? "high" : "low";
}

export const THINKING_GUIDE = `\n\nMode Thinking actif : examine les contraintes, les dépendances, les cas limites et la sécurité avant chaque décision. Vérifie la cohérence des résultats d'outils avant de continuer. Fournis uniquement la réponse utile et un bilan des vérifications, jamais ton raisonnement interne. Respecte le format de sortie et l'acceptation obligatoire du plan.`;
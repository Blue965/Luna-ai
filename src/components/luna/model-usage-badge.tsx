import { cn } from "@/lib/utils";
import type { ModelUsage } from "@/lib/types";

/**
 * Affiche quelle route a réellement répondu : nom choisi dans Luna,
 * identifiant envoyé à la passerelle, modèle servi quand il est identifiable,
 * et repli éventuel après l'échec ou l'absence d'une autre passerelle.
 */
export function ModelUsageBadge({
  model,
  className,
}: {
  model?: ModelUsage;
  className?: string;
}) {
  if (!model) return null;
  const sent =
    model.sentModel ??
    (model.mode === "auto" ? "aucun id (choix passerelle)" : "—");
  const served = model.servedModel ?? "non communiqué";
  const failed = model.failedProviders?.length
    ? model.failedProviders.join(", ")
    : null;
  const fallbackReason =
    model.fallbackReason ?? (failed ? `échec de ${failed}` : null);
  const title = [
    `Modèle choisi : ${model.requestedLabel} (${model.requestedModel})`,
    `Mode : ${model.mode === "auto" ? "Auto" : "modèle précis"}`,
    `Passerelle : ${model.providerLabel}`,
    `Identifiant envoyé : ${sent}`,
    `Modèle servi : ${served}`,
    failed ? `Passerelles en échec : ${failed}` : null,
    model.fallbackReason ? `Motif du repli : ${model.fallbackReason}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <div
      className={cn(
        "mwx-model-usage",
        model.fallback && "is-fallback",
        className,
      )}
      title={title}
      data-provider={model.provider}
      data-fallback={model.fallback ? "true" : "false"}
    >
      <span className="mwx-model-usage-main">
        {model.fallback ? "Repli" : "Modèle"} · {model.requestedLabel} ·{" "}
        {model.mode === "auto" ? "Auto" : "précis"} · servi par{" "}
        {model.providerLabel}
      </span>
      <span className="mwx-model-usage-detail">
        envoi : <code>{sent}</code> · servi : <code>{served}</code>
        {fallbackReason ? ` · repli : ${fallbackReason}` : ""}
      </span>
    </div>
  );
}

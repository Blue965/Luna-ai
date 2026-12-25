/**
 * Créations visuelles — génère des miniatures de jeux Roblox (16:9)
 * et des items UGC / meshes (1:1) via le générateur d'images IA.
 * Les créations de la session sont conservées localement pour être
 * retéléchargées ou réutilisées comme point de départ.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  Loader2,
  Package,
  RefreshCw,
  Sparkles,
  Wand2,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useLunaStore } from "@/hooks/use-luna-store";
import { useDailyCredits } from "@/hooks/use-credits";
import { CreditsPill } from "@/components/luna/credits-pill";
import { RetryCountdown } from "@/components/luna/retry-countdown";
import { useRetryCooldown } from "@/hooks/use-retry-cooldown";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { ThumbArt, UgcArt, type ThumbVariant, type UgcVariant } from "@/components/luna/creation-art";
import type { CreationKind, CreationResult } from "@/lib/types";

type CreationStyle = "auto" | "cartoon" | "cinematic" | "anime" | "minimal";

const STYLES: Array<{ id: CreationStyle; label: string }> = [
  { id: "auto", label: "Automatique" },
  { id: "cartoon", label: "Cartoon 3D" },
  { id: "cinematic", label: "Cinématique" },
  { id: "anime", label: "Anime" },
  { id: "minimal", label: "Minimal" },
];

const KINDS: Array<{
  id: CreationKind;
  label: string;
  sub: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}> = [
  { id: "thumbnail", label: "Miniature de jeu", sub: "Format 16:9 · catalogue Roblox", icon: ImageIcon },
  { id: "ugc", label: "Item UGC / Mesh", sub: "Format 1:1 · accessoire ou mesh", icon: Package },
];

const SUGGESTIONS: Record<CreationKind, string[]> = {
  thumbnail: [
    "Obby volcanique : un avatar saute par-dessus la lave avec un coffre au trésor",
    "Simulateur d'animaux mignons : un œuf géant magique s'ouvre dans des rayons lumineux",
    "Tycoon cyberpunk néon : des bâtiments violets et cyan sous une lune géante",
  ],
  ugc: [
    "Ailes de cristal translucides bleu cyan et violet avec un halo irisé",
    "Hoodie cyberpunk sombre avec bandes néon violettes et capuche lumineuse",
    "Bébé dragon violet mignon aux ailes cyan et aux cornes dorées",
  ],
};

const INSPIRATION: Array<
  | { kind: "thumbnail"; label: string; prompt: string; variant: ThumbVariant }
  | { kind: "ugc"; label: string; prompt: string; variant: UgcVariant }
> = [
  {
    kind: "thumbnail",
    label: "Obby volcanique",
    prompt: "Obby volcanique : un avatar saute par-dessus la lave avec un coffre au trésor",
    variant: "lava",
  },
  {
    kind: "thumbnail",
    label: "Simulateur de pets",
    prompt: "Simulateur d'animaux mignons : un œuf géant magique s'ouvre dans des rayons lumineux",
    variant: "pets",
  },
  {
    kind: "ugc",
    label: "Ailes de cristal",
    prompt: "Ailes de cristal translucides bleu cyan et violet avec un halo irisé",
    variant: "wings",
  },
  {
    kind: "ugc",
    label: "Bébé dragon",
    prompt: "Bébé dragon violet mignon aux ailes cyan et aux cornes dorées",
    variant: "dragon",
  },
];

function imageExtension(dataUrl: string): string {
  if (dataUrl.startsWith("data:image/jpeg") || dataUrl.startsWith("data:image/jpg")) return "jpg";
  if (dataUrl.startsWith("data:image/webp")) return "webp";
  return "png";
}

function downloadCreation(item: CreationResult) {
  const link = document.createElement("a");
  link.href = item.image;
  link.download = `luna-${item.kind}-${item.id.slice(0, 8)}.${imageExtension(item.image)}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function CreationsView() {
  const seed = useLunaStore((s) => s.creationsSeed);
  const setSeed = useLunaStore((s) => s.setCreationsSeed);
  const { credits, applyFromResponse } = useDailyCredits();
  const retry = useRetryCooldown(10_000);
  const [kind, setKind] = useState<CreationKind>(seed?.kind ?? "thumbnail");
  const [prompt, setPrompt] = useState(seed?.prompt ?? "");
  const [style, setStyle] = useState<CreationStyle>("auto");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<CreationResult[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const seededRef = useRef(false);

  const generate = useCallback(
    async (override?: { kind: CreationKind; prompt: string; style?: CreationStyle }) => {
      if (retry.active) return;
      const nextKind = override?.kind ?? kind;
      const nextPrompt = (override?.prompt ?? prompt).trim();
      const nextStyle = override?.style ?? style;
      if (nextPrompt.length < 4) {
        setError("Décris ta création en quelques mots (4 caractères minimum).");
        return;
      }
      setError(null);
      setLoading(true);
      try {
        const response = await apiFetch("/api/ai/creations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: nextKind, prompt: nextPrompt, style: nextStyle }),
        });
        applyFromResponse(response);
        const data = (await response.json().catch(() => null)) as
          | (CreationResult & { error?: string })
          | null;
        if (!response.ok || !data || typeof data.image !== "string") {
          throw new Error(data?.error ?? "La génération a échoué. Réessaie dans un instant.");
        }
        retry.clear();
        setResults((prev) => [data, ...prev].slice(0, 12));
        toast.success(nextKind === "thumbnail" ? "Miniature générée." : "Item UGC généré.");
      } catch (err) {
        setError(err instanceof Error ? err.message : "La génération a échoué.");
        retry.start();
      } finally {
        setLoading(false);
      }
    },
    [applyFromResponse, kind, prompt, style, retry],
  );

  // Demande transmise depuis le site vitrine : pré-remplit et lance la génération.
  useEffect(() => {
    if (seededRef.current) return;
    seededRef.current = true;
    if (!seed) return;
    setKind(seed.kind);
    setPrompt(seed.prompt);
    setSeed(null);
    if (seed.prompt.trim().length >= 4) {
      void generate({ kind: seed.kind, prompt: seed.prompt, style: "auto" });
    }
  }, [seed, setSeed, generate]);

  const pickKind = (next: CreationKind) => {
    setKind(next);
    setError(null);
  };

  const copyFullPrompt = async (item: CreationResult) => {
    try {
      await navigator.clipboard.writeText(item.fullPrompt);
      setCopiedId(item.id);
      toast.success("Prompt complet copié.");
      window.setTimeout(() => setCopiedId((id) => (id === item.id ? null : id)), 1800);
    } catch {
      toast.error("Impossible de copier le prompt.");
    }
  };

  const placeholder = kind === "thumbnail"
    ? "Ex. : miniature d'un obby volcanique, un avatar saute au-dessus de la lave, coffre au trésor, ambiance épique…"
    : "Ex. : ailes de cristal translucides cyan et violet, reflets irisés, halo lumineux, fond studio sombre…";
  const suggestions = SUGGESTIONS[kind];

  return (
    <div className="creation-page">
      <header className="creation-header">
        <div>
          <span className="creation-eyebrow">
            <Wand2 size={13} /> Studio visuel IA
          </span>
          <h1>Créations</h1>
          <p>
            Génère des miniatures de jeux Roblox et des items UGC / meshes prêts à
            publier, à partir d'une simple description.
          </p>
        </div>
        <div className="creation-header-stats">
          <CreditsPill credits={credits} />
          <span>
            <strong>{results.length}</strong>
            créations dans cette session
          </span>
        </div>
      </header>

      <div className="creation-grid">
        <section className="creation-composer" aria-label="Générateur de créations">
          <div className="creation-kind-grid" role="group" aria-label="Type de création">
            {KINDS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="creation-kind"
                aria-pressed={kind === item.id}
                onClick={() => pickKind(item.id)}
              >
                <span className="creation-kind-icon">
                  <item.icon size={18} />
                </span>
                <span>
                  <strong>{item.label}</strong>
                  <small>{item.sub}</small>
                </span>
              </button>
            ))}
          </div>

          <label className="creation-label" htmlFor="creation-prompt">
            Décris ta création
          </label>
          <div className="creation-textarea-wrap">
            <textarea
              id="creation-prompt"
              className="creation-textarea"
              placeholder={placeholder}
              maxLength={1200}
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void generate();
                }
              }}
            />
            <span className="creation-counter">{prompt.length} / 1200</span>
          </div>

          <div className="creation-suggestions">
            {suggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                className="creation-suggestion"
                onClick={() => setPrompt(suggestion)}
              >
                <Sparkles size={12} />
                {suggestion.length > 52 ? `${suggestion.slice(0, 52)}…` : suggestion}
              </button>
            ))}
          </div>

          <div className="creation-label">Direction artistique</div>
          <div className="creation-styles" role="group" aria-label="Style visuel">
            {STYLES.map((item) => (
              <button
                key={item.id}
                type="button"
                className="creation-style"
                aria-pressed={style === item.id}
                onClick={() => setStyle(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {error && (
            <div className="creation-error" role="alert">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          {retry.active && !loading ? (
            <RetryCountdown active={retry.active} seconds={retry.remainingSeconds} />
          ) : null}

          <button
            type="button"
            className="creation-generate"
            disabled={loading || retry.active}
            onClick={() => void generate()}
          >
            {loading ? (
              <>
                <Loader2 size={17} className="animate-spin" />
                Luna imagine votre création…
              </>
            ) : (
              <>
                <Wand2 size={17} />
                {kind === "thumbnail" ? "Générer la miniature" : "Générer l'item UGC"}
              </>
            )}
          </button>
          <p className="creation-hint">
            {kind === "thumbnail"
              ? "Image 16:9 optimisée pour la vignette de ton expérience Roblox."
              : "Image 1:1 sur fond studio, prête pour une fiche d'accessoire ou un mesh."}{" "}
            Vérifie les droits avant publication.
          </p>
        </section>

        <section className="creation-stage" aria-label="Résultat et historique">
          {loading && (
            <div className={cn("creation-loading", kind === "ugc" && "is-square")}>
              <div className="creation-loading-glow" />
              <Loader2 size={26} className="animate-spin" />
              <strong>Composition de l'image…</strong>
              <span>Luna dessine les détails, l'éclairage et la composition.</span>
            </div>
          )}

          {!loading && results.length === 0 && (
            <div className="creation-empty">
              <span className="creation-empty-badge">
                <Sparkles size={13} /> Inspiration
              </span>
              <h2>Ta première création t'attend</h2>
              <p>
                Choisis une idée ci-dessous ou décris ton propre concept. Le résultat
                apparaîtra ici avec ses options de téléchargement.
              </p>
              <div className="creation-inspiration-grid">
                {INSPIRATION.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    className="creation-inspiration"
                    data-kind={item.kind}
                    onClick={() => {
                      setKind(item.kind);
                      setPrompt(item.prompt);
                      setError(null);
                    }}
                  >
                    <span className="creation-inspiration-art">
                      {item.kind === "thumbnail" ? (
                        <ThumbArt variant={item.variant as ThumbVariant} />
                      ) : (
                        <UgcArt variant={item.variant as UgcVariant} />
                      )}
                    </span>
                    <span className="creation-inspiration-label">
                      <strong>{item.label}</strong>
                      <small>{item.kind === "thumbnail" ? "Miniature" : "Item UGC"}</small>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {!loading && results.length > 0 && (
            <>
              <article className="creation-result" key={results[0].id}>
                <div
                  className={cn(
                    "creation-result-media",
                    results[0].kind === "ugc" && "is-square",
                  )}
                >
                  <img
                    src={results[0].image}
                    alt={
                      results[0].kind === "thumbnail"
                        ? `Miniature générée : ${results[0].prompt}`
                        : `Item UGC généré : ${results[0].prompt}`
                    }
                  />
                  <span className="creation-result-tag">
                    {results[0].kind === "thumbnail" ? "Miniature 16:9" : "Item UGC 1:1"}
                  </span>
                </div>
                <div className="creation-result-body">
                  <p className="creation-result-prompt">« {results[0].prompt} »</p>
                  <div className="creation-result-actions">
                    <button
                      type="button"
                      className="creation-action primary"
                      onClick={() => downloadCreation(results[0])}
                    >
                      <Download size={15} /> Télécharger l'image
                    </button>
                    <button
                      type="button"
                      className="creation-action"
                      onClick={() => void copyFullPrompt(results[0])}
                    >
                      {copiedId === results[0].id ? <Check size={15} /> : <Copy size={15} />}
                      {copiedId === results[0].id ? "Prompt copié" : "Copier le prompt"}
                    </button>
                    <button
                      type="button"
                      className="creation-action"
                      onClick={() => {
                        setKind(results[0].kind);
                        setPrompt(results[0].prompt);
                        setError(null);
                      }}
                    >
                      <RefreshCw size={15} /> Réutiliser
                    </button>
                  </div>
                </div>
              </article>

              {results.length > 1 && (
                <div className="creation-history">
                  <h2>Créations précédentes</h2>
                  <div className="creation-history-row">
                    {results.slice(1).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="creation-thumb"
                        title={`Télécharger : ${item.prompt}`}
                        onClick={() => downloadCreation(item)}
                      >
                        <img
                          src={item.image}
                          alt={`Création précédente : ${item.prompt}`}
                          loading="lazy"
                        />
                        <span>
                          <Download size={13} />
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

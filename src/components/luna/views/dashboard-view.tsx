import { apiFetch } from "@/lib/api-client";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  ArrowUp,
  Bot,
  Bug,
  Gamepad2,
  Hammer,
  History,
  Image as ImageIcon,
  Package,
  Settings,
  Sparkles,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useLunaStore } from "@/hooks/use-luna-store";
import { ThumbArt, UgcArt } from "@/components/luna/creation-art";
import type {
  AssistantType,
  CreationKind,
  UserStats,
  ViewId,
} from "@/lib/types";

type DashMode = "mission" | "thumbnail" | "ugc";

const MODES: Array<{
  id: DashMode;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  placeholder: string;
}> = [
  {
    id: "mission",
    label: "Agent Luna",
    icon: Bot,
    placeholder:
      "Décris ton idée de jeu, de script ou de mécanique : « Ajoute un système de pets avec œufs à éclore… »",
  },
  {
    id: "thumbnail",
    label: "Miniature",
    icon: ImageIcon,
    placeholder:
      "Décris la miniature de ton jeu : « Obby volcanique, un avatar saute au-dessus de la lave… »",
  },
  {
    id: "ugc",
    label: "Item UGC",
    icon: Package,
    placeholder:
      "Décris ton accessoire ou mesh : « Ailes de cristal cyan et violet, reflets irisés… »",
  },
];

const QUICK_ACCESS: Array<{
  view: ViewId;
  icon: React.ComponentType<{ className?: string; size?: number }>;
  title: string;
  text: string;
  tone: string;
}> = [
  {
    view: "mission",
    icon: Bot,
    title: "Agent Luna",
    text: "Créer, modifier ou exporter un jeu dans Studio",
    tone: "violet",
  },
  {
    view: "creations",
    icon: Wand2,
    title: "Créations visuelles",
    text: "Miniatures de jeux et items UGC par IA",
    tone: "cyan",
  },
  {
    view: "atelier",
    icon: Hammer,
    title: "Atelier Luau",
    text: "Générer un script propre et commenté",
    tone: "amber",
  },
  {
    view: "clinique",
    icon: Bug,
    title: "Clinique du code",
    text: "Analyser une erreur Output et la corriger",
    tone: "rose",
  },
  {
    view: "economie",
    icon: Gamepad2,
    title: "Gameplay & économie",
    text: "Équilibrer progression, quêtes et boutique",
    tone: "emerald",
  },
  {
    view: "historique",
    icon: History,
    title: "Historique",
    text: "Retrouver toutes tes conversations",
    tone: "sky",
  },
];

const SUGGESTIONS: Array<{
  icon: React.ComponentType<{ className?: string; size?: number }>;
  title: string;
  text: string;
  mode: DashMode;
  prompt: string;
}> = [
  {
    icon: Sparkles,
    title: "Jeu d’aventure complet",
    text: "Monde, GUI, VFX et export .rbxlx",
    mode: "mission",
    prompt:
      "Crée un petit jeu d'aventure complet avec GUI, VFX et SFX, puis exporte-le en .rbxlx",
  },
  {
    icon: ImageIcon,
    title: "Miniature d’obby",
    text: "Vignette 16:9 prête pour le catalogue",
    mode: "thumbnail",
    prompt:
      "Obby volcanique : un avatar saute par-dessus la lave avec un coffre au trésor",
  },
  {
    icon: Package,
    title: "Ailes UGC",
    text: "Concept 1:1 sur fond studio",
    mode: "ugc",
    prompt:
      "Ailes de cristal translucides bleu cyan et violet avec un halo irisé",
  },
];

export function DashboardView() {
  const user = useLunaStore((s) => s.user);
  const setView = useLunaStore((s) => s.setView);
  const setMissionSeed = useLunaStore((s) => s.setMissionSeed);
  const setCreationsSeed = useLunaStore((s) => s.setCreationsSeed);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [mode, setMode] = useState<DashMode>("mission");
  const [draft, setDraft] = useState("");

  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/stats")
      .then((response) => (response.ok ? response.json() : Promise.reject()))
      .then((json) => {
        if (!cancelled) setStats(json as UserStats);
      })
      .catch(() => {
        if (!cancelled)
          setStats({
            generations: 0,
            bugs: 0,
            gameplay: 0,
            total: 0,
            recent: [],
          });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!user) return null;

  const labels: Record<AssistantType, string> = {
    mission: "Agent Luna",
    atelier: "Atelier Luau",
    clinique: "Clinique",
    gameplay: "Gameplay",
  };

  const launch = (target: DashMode = mode, text = draft) => {
    const prompt = text.trim();
    if (target === "mission") {
      setCreationsSeed(null);
      setMissionSeed(prompt || null);
      setView("mission");
    } else {
      setMissionSeed(null);
      setCreationsSeed({ prompt, kind: target as CreationKind });
      setView("creations");
    }
  };

  const activeMode = MODES.find((m) => m.id === mode) ?? MODES[0];
  const firstName = user.displayName || user.username;

  return (
    <div className="workspace-page dash-page">
      <header className="dash-top">
        <div>
          <span className="dash-eyebrow">
            <Sparkles size={13} /> Studio Luna
          </span>
          <h1>Bonjour, {firstName}</h1>
          <p>Choisis un outil ou lance une nouvelle création en quelques mots.</p>
        </div>
        <Button variant="outline" onClick={() => setView("parametres")}>
          <Settings size={15} />
          Paramètres
        </Button>
      </header>

      <section className="dash-composer-card">
        <div className="dash-composer-glow" aria-hidden="true" />
        <div className="dash-composer-head">
          <h2>Que veux-tu créer aujourd’hui&nbsp;?</h2>
          <span>Luna garde le contrôle : chaque modification dans Studio passe par un plan validé.</span>
        </div>
        <div className="dash-composer">
          <textarea
            aria-label="Décris ta création"
            rows={2}
            maxLength={4000}
            placeholder={activeMode.placeholder}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                launch();
              }
            }}
          />
          <div className="dash-composer-bar">
            {MODES.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="mode-chip"
                  aria-pressed={mode === item.id}
                  onClick={() => setMode(item.id)}
                >
                  <Icon size={13} />
                  {item.label}
                </button>
              );
            })}
            <span className="flex-1" />
            <button
              type="button"
              className="dash-send"
              aria-label="Lancer la création"
              onClick={() => launch()}
            >
              <ArrowUp size={17} />
            </button>
          </div>
        </div>

        <div className="dash-suggestions">
          {SUGGESTIONS.map((item) => (
            <button
              key={item.title}
              type="button"
              className="dash-suggestion"
              onClick={() => launch(item.mode, item.prompt)}
            >
              <span className="dash-suggestion-icon">
                <item.icon size={15} />
              </span>
              <span>
                <strong>{item.title}</strong>
                <small>{item.text}</small>
              </span>
              <ArrowRight size={14} />
            </button>
          ))}
        </div>
      </section>

      <section className="dash-showcase">
        <button
          type="button"
          className="dash-showcase-card"
          onClick={() => {
            setMode("thumbnail");
            setDraft("");
          }}
        >
          <span className="dash-showcase-art aspect-video">
            <ThumbArt variant="tycoon" />
          </span>
          <span className="dash-showcase-copy">
            <small>Miniatures de jeux · 16:9</small>
            <strong>Donne à ton expérience une vignette qui clique.</strong>
            <span>
              Générer une miniature <ArrowRight size={13} />
            </span>
          </span>
        </button>
        <button
          type="button"
          className="dash-showcase-card"
          onClick={() => {
            setMode("ugc");
            setDraft("");
          }}
        >
          <span className="dash-showcase-art aspect-square">
            <UgcArt variant="wings" />
          </span>
          <span className="dash-showcase-copy">
            <small>Items UGC &amp; meshes · 1:1</small>
            <strong>Imagine ton prochain accessoire en quelques secondes.</strong>
            <span>
              Générer un item UGC <ArrowRight size={13} />
            </span>
          </span>
        </button>
      </section>

      <section className="workspace-metrics dash-metrics">
        {(
          [
            ["Scripts générés", stats?.generations ?? null, Hammer],
            ["Bugs analysés", stats?.bugs ?? null, Bug],
            ["Sessions gameplay", stats?.gameplay ?? null, Gamepad2],
          ] as const
        ).map(([label, value, Icon]) => (
          <div key={String(label)}>
            <span>{String(label)}</span>
            {value === null ? (
              <Skeleton className="h-8 w-16" />
            ) : (
              <strong>{String(value)}</strong>
            )}
            <Icon className="h-4 w-4" />
          </div>
        ))}
      </section>

      <section className="workspace-section">
        <div className="workspace-section-heading">
          <h2>Outils de développement</h2>
          <button onClick={() => setView("creations")}>
            Studio visuel <ArrowRight size={14} />
          </button>
        </div>
        <div className="dash-tool-grid">
          {QUICK_ACCESS.map((item) => (
            <button
              key={item.view}
              type="button"
              data-tone={item.tone}
              onClick={() => setView(item.view)}
            >
              <span className="dash-tool-icon">
                <item.icon size={18} />
              </span>
              <strong>{item.title}</strong>
              <p>{item.text}</p>
              <ArrowRight size={15} className="dash-tool-arrow" />
            </button>
          ))}
        </div>
      </section>

      <section className="workspace-section dash-recent">
        <div className="workspace-section-heading">
          <h2>Activité récente</h2>
          <button onClick={() => setView("historique")}>
            Tout voir <ArrowRight size={14} />
          </button>
        </div>
        <div className="workspace-recent-list">
          {stats === null ? (
            <Skeleton className="h-16 w-full" />
          ) : stats.recent.length === 0 ? (
            <div className="workspace-empty">
              <Bot size={22} />
              <strong>Aucune mission pour le moment</strong>
              <span>Lance ta première création avec l’Agent Luna.</span>
            </div>
          ) : (
            stats.recent.slice(0, 5).map((conversation) => (
              <button
                key={conversation.id}
                onClick={() => {
                  if (conversation.assistantType === "mission") {
                    useLunaStore.setState({ missionId: conversation.id });
                    setView("mission");
                  } else setView("historique");
                }}
              >
                <span>{labels[conversation.assistantType]}</span>
                <strong>{conversation.title}</strong>
                <time>
                  {new Date(conversation.updatedAt).toLocaleDateString(
                    "fr-FR",
                    { day: "numeric", month: "short" },
                  )}
                </time>
                <ArrowRight size={15} />
              </button>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

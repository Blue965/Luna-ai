import { apiFetch } from "@/lib/api-client";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Bot,
  Box,
  Bug,
  Gamepad2,
  Hammer,
  Settings,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { useLunaStore } from "@/hooks/use-luna-store";
import type { AssistantType, UserStats, ViewId } from "@/lib/types";

const QUICK_ACCESS: Array<{
  view: ViewId;
  icon: React.ComponentType<{ className?: string; size?: number }>;
  title: string;
  text: string;
}> = [
  {
    view: "mission",
    icon: Bot,
    title: "Agent Luna",
    text: "Créer, modifier ou exporter",
  },
  {
    view: "atelier",
    icon: Hammer,
    title: "Atelier Luau",
    text: "Générer un système",
  },
  {
    view: "clinique",
    icon: Bug,
    title: "Clinique",
    text: "Analyser une erreur",
  },
  {
    view: "economie",
    icon: Gamepad2,
    title: "Gameplay",
    text: "Équilibrer la progression",
  },
];

const LAUNCHES: Array<{
  icon: React.ComponentType<{ className?: string; size?: number }>;
  title: string;
  text: string;
  prompt: string;
}> = [
  {
    icon: Bot,
    title: "Jeu d’aventure",
    text: "Monde, GUI, VFX et export .rbxlx",
    prompt:
      "Crée un petit jeu d'aventure complet avec GUI, VFX et SFX, puis exporte-le en .rbxlx",
  },
  {
    icon: Gamepad2,
    title: "Quêtes quotidiennes",
    text: "Plan DataStore avant d’écrire",
    prompt:
      "Fais-moi un plan pour ajouter des récompenses quotidiennes avec sauvegarde DataStore",
  },
  {
    icon: Box,
    title: "Lire Studio",
    text: "Arborescence du jeu ouvert",
    prompt: "Montre-moi l'arborescence de mon jeu ouvert dans Studio",
  },
  {
    icon: Bug,
    title: "Playtest",
    text: "Console et erreurs en direct",
    prompt: "Lance un playtest et dis-moi si la console a des erreurs",
  },
];

export function DashboardView() {
  const user = useLunaStore((s) => s.user);
  const setView = useLunaStore((s) => s.setView);
  const setMissionSeed = useLunaStore((s) => s.setMissionSeed);
  const [stats, setStats] = useState<UserStats | null>(null);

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

  return (
    <div className="workspace-page">
      <header className="workspace-welcome">
        <h1>Vue d’ensemble</h1>
        <Button variant="outline" onClick={() => setView("parametres")}>
          <Settings size={15} />
          {user.username}
        </Button>
      </header>
      <section className="workspace-hero">
        <div className="workspace-section-heading">
          <h2>Nouvelle mission</h2>
          <button onClick={() => setView("mission")}>
            Ouvrir le studio <ArrowRight size={14} />
          </button>
        </div>
        <div className="workspace-launch">
          {LAUNCHES.map((item) => (
            <button
              key={item.title}
              onClick={() => {
                setMissionSeed(item.prompt);
                setView("mission");
              }}
            >
              <item.icon size={16} />
              <strong>{item.title}</strong>
              <span>{item.text}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="workspace-metrics">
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
        </div>
        <div className="workspace-tool-grid">
          {QUICK_ACCESS.map((item) => (
            <button key={item.view} onClick={() => setView(item.view)}>
              <span>
                <item.icon size={18} />
              </span>
              <div>
                <strong>{item.title}</strong>
                <p>{item.text}</p>
              </div>
              <ArrowRight size={15} />
            </button>
          ))}
        </div>
      </section>

      <section className="workspace-section workspace-recent">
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

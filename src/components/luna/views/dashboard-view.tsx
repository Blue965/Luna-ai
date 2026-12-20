
/**
 * Vue d'ensemble : message de bienvenue personnalisé, pseudonyme et avatar
 * Roblox, statistiques réelles, activité récente, accès rapides.
 */
import { apiFetch } from "@/lib/api-client";
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, Bot, Bug, Gamepad2, Hammer, Layers3, Loader2, Rocket, Sparkles, WandSparkles, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { UserAvatar } from "@/components/luna/user-avatar";
import { DemoBadge } from "@/components/luna/demo-badge";
import { useLunaStore } from "@/hooks/use-luna-store";
import type { AssistantType, UserStats, ViewId } from "@/lib/types";

const QUICK_ACCESS: Array<{ view: ViewId; icon: React.ComponentType<{ className?: string }>; title: string; text: string }> = [
  { view: "mission", icon: Bot, title: "Chat Luna", text: "Plan d'action accepté étape par étape, outils Roblox" },
  { view: "atelier", icon: Hammer, title: "Atelier Luau", text: "Générer un script propre et sécurisé" },
  { view: "clinique", icon: Bug, title: "Clinique du Code", text: "Réparer une erreur de l'Output" },
  { view: "economie", icon: Gamepad2, title: "Économie & Gameplay", text: "Équilibrer XP, prix et récompenses" },
];

function StatCard({ label, value, icon: Icon, accent }: { label: string; value: number | null; icon: React.ComponentType<{ className?: string }>; accent: string }) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-925 p-5">
      <div className="flex items-center justify-between">
        <span className="text-[12.5px] text-zinc-400">{label}</span>
        <span className={`rounded-md border p-1.5 ${accent}`}>
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </div>
      {value === null ? (
        <Skeleton className="mt-3 h-8 w-16 bg-zinc-800" />
      ) : (
        <p className="mt-2 text-3xl font-bold tabular-nums tracking-tight text-zinc-50">{value}</p>
      )}
    </div>
  );
}

export function DashboardView() {
  const user = useLunaStore((s) => s.user);
  const setView = useLunaStore((s) => s.setView);
  const [stats, setStats] = useState<UserStats | null>(null);

  // Chargement des statistiques via callbacks (aucun setState synchrone dans l'effet).
  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/stats")
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("stats"))))
      .then((json) => {
        if (!cancelled) setStats(json as UserStats);
      })
      .catch(() => {
        // Le dashboard reste utilisable sans stats (valeurs à 0).
        if (!cancelled) {
          setStats({ generations: 0, bugs: 0, gameplay: 0, total: 0, recent: [] });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!user) return null;

  const hour = new Date().getHours();
  const greeting = hour < 6 ? "Bonne nuit" : hour < 12 ? "Bonjour" : hour < 18 ? "Bon après-midi" : "Bonsoir";

  const ASSISTANT_LABEL: Record<AssistantType, string> = {
    mission: "Chat Luna",
    atelier: "Atelier Luau",
    clinique: "Clinique du Code",
    gameplay: "Économie & Gameplay",
  };

  return (
    <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8">
      {/* Bienvenue */}
      <div className="flex flex-wrap items-center gap-4">
        <UserAvatar username={user.username} avatarUrl={user.avatarUrl} avatarColor={user.avatarColor} size={56} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-zinc-50 sm:text-2xl">
              {greeting}, <span className="text-violet-300">{user.username}</span>
            </h1>
            {user.isDemo ? <DemoBadge /> : null}
          </div>
          <p className="mt-1 text-[13.5px] text-zinc-400">
            {user.isDemo
              ? "Compte de démonstration — explore librement les trois assistants."
              : "Prêt à construire quelque chose de solide aujourd'hui ?"}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setView("parametres")}
          className="ml-auto border-zinc-700 text-zinc-300 hover:bg-zinc-800"
        >
          <Sparkles className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          Paramètres
        </Button>
      </div>

      {/* Centre de mission Luna */}
      <section className="relative mt-8 overflow-hidden rounded-2xl border border-violet-500/25 bg-gradient-to-br from-violet-600/18 via-zinc-950 to-sky-500/10 p-5 shadow-[0_24px_80px_-48px_rgba(124,58,237,.55)] sm:p-7">
        <div aria-hidden="true" className="absolute -right-20 -top-24 h-72 w-72 rounded-full bg-violet-500/20 blur-[90px]" />
        <div aria-hidden="true" className="absolute bottom-0 right-1/3 h-32 w-32 rounded-full bg-sky-400/10 blur-[70px]" />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-violet-400/25 bg-violet-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-violet-200">
              <Zap className="h-3 w-3 fill-current" aria-hidden="true" />
              Luna Agent actif
            </span>
            <h2 className="mt-4 text-2xl font-bold tracking-tight text-zinc-50 sm:text-3xl">
              Transforme une idée en jeu Roblox réel.
            </h2>
            <p className="mt-2 max-w-xl text-[13.5px] leading-relaxed text-zinc-400">
              Luna peut concevoir la boucle de gameplay, générer les scripts, construire les
              objets 3D, créer les VFX et exporter un .rbxlx jouable.
            </p>
          </div>
          <Button
            onClick={() => setView("mission")}
            className="h-11 shrink-0 gap-2 bg-violet-600 px-5 text-white shadow-lg shadow-violet-950/40 hover:bg-violet-500"
          >
            <Rocket className="h-4 w-4" aria-hidden="true" />
            Créer mon jeu
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <div className="relative mt-6 grid gap-2 sm:grid-cols-3">
          {[
            { icon: WandSparkles, title: "Construire", text: "Scripts, UI, gameplay" },
            { icon: Layers3, title: "Composer", text: "Modèles, VFX, audio" },
            { icon: Rocket, title: "Exporter", text: "Jeu .rbxlx complet" },
          ].map((item) => (
            <div key={item.title} className="flex items-center gap-3 rounded-xl border border-white/8 bg-black/20 px-3 py-3 backdrop-blur-sm">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-violet-400/20 bg-violet-500/10">
                <item.icon className="h-4 w-4 text-violet-300" aria-hidden="true" />
              </span>
              <div>
                <p className="text-[12.5px] font-semibold text-zinc-100">{item.title}</p>
                <p className="text-[11px] text-zinc-500">{item.text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Statistiques */}
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <StatCard label="Scripts générés" value={stats?.generations ?? null} icon={Hammer} accent="border-violet-500/30 bg-violet-500/10 text-violet-400" />
        <StatCard label="Bugs analysés" value={stats?.bugs ?? null} icon={Bug} accent="border-sky-500/30 bg-sky-500/10 text-sky-400" />
        <StatCard label="Conversations gameplay" value={stats?.gameplay ?? null} icon={Gamepad2} accent="border-emerald-500/30 bg-emerald-500/10 text-emerald-400" />
      </div>

      {/* Accès rapides */}
      <h2 className="mt-10 text-[15px] font-semibold text-zinc-100">Accès rapides</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {QUICK_ACCESS.map((item) => (
          <button
            key={item.view}
            type="button"
            onClick={() => setView(item.view)}
            className="group rounded-xl border border-zinc-800 bg-zinc-925 p-4 text-left transition-colors hover:border-violet-500/40 hover:bg-zinc-900 focus-visible:outline-2 focus-visible:outline-violet-500"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-md border border-zinc-700/70 bg-zinc-900">
              <item.icon className="h-4 w-4 text-violet-400" aria-hidden="true" />
            </span>
            <p className="mt-3 text-[14px] font-semibold text-zinc-100">{item.title}</p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-zinc-400">{item.text}</p>
            <span className="mt-3 inline-flex items-center gap-1 text-[12px] font-medium text-violet-400 opacity-0 transition-opacity group-hover:opacity-100">
              Ouvrir <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </span>
          </button>
        ))}
      </div>

      {/* Activité récente */}
      <h2 className="mt-10 text-[15px] font-semibold text-zinc-100">Activité récente</h2>
      <div className="mt-3 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-925">
        {stats === null ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-10 w-full bg-zinc-800/70" />
            <Skeleton className="h-10 w-full bg-zinc-800/70" />
            <Skeleton className="h-10 w-full bg-zinc-800/70" />
          </div>
        ) : stats.recent.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
            <p className="text-[14px] font-medium text-zinc-300">Aucune activité pour le moment</p>
            <p className="max-w-sm text-[13px] text-zinc-500">
              Lance ta première génération dans l&apos;Atelier Luau : elle apparaîtra ici automatiquement.
            </p>
            <Button onClick={() => setView("atelier")} className="mt-2 bg-violet-600 text-white hover:bg-violet-500">
              Ouvrir l&apos;Atelier Luau
            </Button>
          </div>
        ) : (
          <ul className="divide-y divide-zinc-800/70">
            {stats.recent.map((conversation) => (
              <li key={conversation.id}>
                <button
                  type="button"
                  onClick={() => setView("historique")}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-900/70 focus-visible:outline-2 focus-visible:outline-violet-500"
                >
                  <span className="rounded-md border border-zinc-700/60 bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-zinc-300">
                    {ASSISTANT_LABEL[conversation.assistantType]}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[13.5px] text-zinc-200">{conversation.title}</span>
                  <span className="shrink-0 text-[12px] tabular-nums text-zinc-500">
                    {new Date(conversation.updatedAt).toLocaleDateString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * MissionWorkspace — coque de l'Agent Luna.
 *
 * Un espace de travail focalisé sur la conversation : le fil de discussion
 * occupe la scène centrale, tandis qu'un rail de pilotage discret regroupe
 * les plans, les exports, le contexte du projet et le journal d'exécution.
 */
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  AlertCircle,
  Box,
  ChevronLeft,
  ClipboardList,
  Copy,
  FileBox,
  FileCode2,
  FolderTree,
  Loader2,
  Menu,
  MessageSquarePlus,
  MonitorPlay,
  Package,
  PanelRight,
  Plus,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import type { MissionActivity, StudioLogView } from "@/lib/types";
import { useLunaStore } from "@/hooks/use-luna-store";
import { LunaMark } from "@/components/luna/logo";
import { LuauEditor } from "./luau-highlighter";
import { StudioExplorer } from "./studio-explorer";
import { StudioJournal } from "./studio-desk";
import {
  copyText,
  isScript,
  parseHierarchy,
  type StudioObject,
} from "@/lib/studio-explorer";

export type WorkspaceRailTab = "plans" | "exports" | "studio" | "journal";
type MobileView = "chat" | WorkspaceRailTab;

interface MissionWorkspaceProps {
  desktop?: boolean;
  projectName?: string | null;
  projectId?: string | number | null;
  connected: boolean;
  busy: boolean;
  executing: boolean;
  activity: MissionActivity[];
  onMenu: () => void;
  onConnect: () => void;
  onReference?: (path: string) => void;
  onReset: () => void;
  resetDisabled?: boolean;
  trackingError: boolean;
  onRetry: () => void;
  plansCount: number;
  exportsCount: number;
  plansList: ReactNode;
  exportsList: ReactNode;
  children: ReactNode;
}

const RAIL_TABS: Array<{
  id: WorkspaceRailTab;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}> = [
  { id: "plans", label: "Plans", icon: ClipboardList },
  { id: "exports", label: "Exports", icon: Package },
  { id: "studio", label: "Studio", icon: FolderTree },
  { id: "journal", label: "Journal", icon: Activity },
];

async function readStudio(action: "hierarchy" | "script", chemin?: string) {
  const res = await apiFetch("/api/studio/connection", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, chemin }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Lecture impossible.");
  return data.content as string;
}

export function MissionWorkspace({
  desktop = false,
  projectName,
  projectId,
  connected,
  busy,
  executing,
  activity,
  onMenu,
  onConnect,
  onReference,
  onReset,
  resetDisabled,
  trackingError,
  onRetry,
  plansCount,
  exportsCount,
  plansList,
  exportsList,
  children,
}: MissionWorkspaceProps) {
  const userId = useLunaStore((s) => s.user?.id);
  const [tab, setTab] = useState<WorkspaceRailTab>("plans");
  const [railOpen, setRailOpen] = useState(!desktop);
  const [mobileView, setMobileView] = useState<MobileView>("chat");
  const [selectedId, setSelectedId] = useState("");
  const [showCode, setShowCode] = useState(false);

  const hierarchy = useQuery({
    queryKey: ["hierarchy", userId, projectId],
    queryFn: () => readStudio("hierarchy"),
    enabled: connected,
    refetchInterval: busy ? 6000 : 25000,
    retry: false,
    gcTime: 0,
  });
  const logs = useQuery({
    queryKey: ["console", userId, projectId],
    queryFn: async () => {
      const res = await apiFetch("/api/studio/connection?view=logs");
      if (!res.ok) throw new Error();
      return (await res.json()) as StudioLogView[];
    },
    enabled: connected,
    refetchInterval: busy ? 2500 : 7500,
    retry: false,
    gcTime: 0,
  });

  const nodes = useMemo(
    () => parseHierarchy(connected ? (hierarchy.data ?? "") : ""),
    [connected, hierarchy.data],
  );
  const selected = nodes.find((node) => node.id === selectedId);
  const script = selected && isScript(selected) ? selected : undefined;
  const ambiguous =
    script &&
    [script.id, ...script.parents].some((id) => {
      const part = nodes.find((node) => node.id === id);
      return (
        part &&
        (part.name.includes("/") ||
          nodes.some((node) => node.id !== id && node.path === part.path))
      );
    });
  const code = useQuery({
    queryKey: ["source", userId, projectId, script?.path],
    queryFn: () => readStudio("script", script?.path),
    enabled: connected && !!script && showCode && !ambiguous,
    retry: false,
    gcTime: 0,
  });
  const source = code.data;

  const select = (node: StudioObject) => {
    setSelectedId(node.id);
    setShowCode(isScript(node));
  };

  const openTab = (next: WorkspaceRailTab) => {
    setTab(next);
    setMobileView((view) => (view === "chat" ? view : next));
  };

  const openMobile = (next: MobileView) => {
    setMobileView(next);
    if (next !== "chat") setTab(next);
  };

  const codeVisible = !!script && showCode && tab === "studio";

  const counts: Partial<Record<WorkspaceRailTab, number>> = {
    plans: plansCount,
    exports: exportsCount,
  };

  return (
    <div
      className={`mw${desktop ? " is-desktop" : ""}`}
      data-rail={desktop ? (railOpen ? "open" : "closed") : "open"}
    >
      <header className="mw-top">
        {desktop ? null : (
          <button
            type="button"
            className="mw-menu"
            onClick={onMenu}
            aria-label="Ouvrir la navigation"
          >
            <Menu size={19} />
          </button>
        )}

        <div className="mw-title">
          <span className="mw-title-mark">
            <LunaMark className="size-5" />
          </span>
          <div>
            <strong>Agent Luna</strong>
            <span>
              <Sparkles size={11} /> Mode expert
            </span>
          </div>
        </div>

        <span className="mw-project" title={projectName || "Nouveau projet"}>
          <Box size={14} />
          <span>{projectName || "Nouveau projet"}</span>
        </span>

        <span className="mw-spacer" />

        {trackingError ? (
          <button type="button" className="mw-alert" onClick={onRetry}>
            <AlertCircle size={14} />
            Suivi interrompu · Réessayer
          </button>
        ) : (
          <span className="mw-state" data-busy={busy}>
            <span className="pulse-dot" />
            {executing
              ? "Exécution en cours"
              : busy
                ? "Luna réfléchit"
                : "Prêt à créer"}
          </span>
        )}

        <button
          type="button"
          className="mw-studio-btn"
          data-connected={connected}
          onClick={onConnect}
          aria-label="Gérer la connexion Roblox Studio"
        >
          <MonitorPlay size={15} />
          <span className="mw-studio-label">
            {connected ? "Studio connecté" : "Connecter Studio"}
          </span>
        </button>

        {desktop ? (
          <button
            type="button"
            className="mw-rail-toggle"
            data-active={railOpen}
            aria-pressed={railOpen}
            onClick={() => setRailOpen((open) => !open)}
            title={railOpen ? "Masquer le pilotage" : "Afficher le pilotage"}
          >
            <PanelRight size={15} />
            <span>Pilotage</span>
            {plansCount ? <small>{plansCount}</small> : null}
          </button>
        ) : (
          <button
            type="button"
            className="mw-new"
            onClick={onReset}
            disabled={resetDisabled}
            aria-label="Nouvelle mission"
          >
            <Plus size={15} />
            <span>Nouvelle mission</span>
          </button>
        )}
      </header>

      <nav className="mw-mobile-tabs" aria-label="Navigation de la mission">
        <button
          type="button"
          aria-pressed={mobileView === "chat"}
          onClick={() => openMobile("chat")}
        >
          <Sparkles size={14} />
          Conversation
        </button>
        {RAIL_TABS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={mobileView === item.id}
              onClick={() => openMobile(item.id)}
            >
              <Icon size={14} />
              {item.label}
              {counts[item.id] ? (
                <span className="mw-tab-count">{counts[item.id]}</span>
              ) : null}
            </button>
          );
        })}
      </nav>

      <div className="mw-body" data-mobile={mobileView}>
        <section className="mw-chat" aria-label="Conversation avec Luna">
          {children}
        </section>

        {desktop && !railOpen ? null : (
        <aside className="mw-rail" aria-label="Pilotage et contexte">
          <div className="mw-rail-top">
            <div className="mw-rail-heading">
              <div>
                <span className="mw-rail-eyebrow">Espace expert</span>
                <strong>Pilotage</strong>
              </div>
              <span className="mw-rail-safe">
                <span className="pulse-dot" /> Plan validé avant action
              </span>
            </div>

            <div
              className="mw-rail-tabs"
              role="tablist"
              aria-label="Panneaux de pilotage"
            >
              {RAIL_TABS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === item.id}
                    data-active={tab === item.id}
                    onClick={() => openTab(item.id)}
                  >
                    <Icon size={14} />
                    <span>{item.label}</span>
                    {counts[item.id] ? <small>{counts[item.id]}</small> : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mw-rail-body scrollbar-thin">
            {tab === "plans" ? (
              <div className="mw-panel mw-panel-plans" role="tabpanel">
                {plansCount ? (
                  <div className="mw-plan-list">{plansList}</div>
                ) : (
                  <div className="mw-panel-empty">
                    <span className="mw-panel-empty-icon">
                      <ClipboardList size={18} />
                    </span>
                    <strong>Aucun plan pour l’instant</strong>
                    <p>
                      Décris ton idée dans la conversation : Luna préparera un
                      plan détaillé à valider ici et dans le fil.
                    </p>
                  </div>
                )}
              </div>
            ) : null}

            {tab === "exports" ? (
              <div className="mw-panel mw-panel-exports" role="tabpanel">
                {exportsCount ? (
                  <div className="mw-export-list">{exportsList}</div>
                ) : (
                  <div className="mw-panel-empty">
                    <span className="mw-panel-empty-icon">
                      <FileBox size={18} />
                    </span>
                    <strong>Aucun export disponible</strong>
                    <p>
                      Les fichiers <code>.rbxlx</code> générés pour cette
                      mission apparaîtront ici, prêts à télécharger.
                    </p>
                  </div>
                )}
              </div>
            ) : null}

            {tab === "studio" ? (
              <div className="mw-panel mw-panel-studio" role="tabpanel">
                {codeVisible && script ? (
                  <div className="mw-code">
                    <div className="mw-code-head">
                      <button
                        type="button"
                        className="mw-code-back"
                        aria-label="Retour à l’explorateur"
                        title="Retour à l’explorateur"
                        onClick={() => setShowCode(false)}
                      >
                        <ChevronLeft size={16} />
                      </button>
                      <span className="mw-code-icon">
                        <FileCode2 size={14} />
                      </span>
                      <div className="mw-code-title">
                        <strong>{script.name}</strong>
                        <small title={script.path}>{script.path}</small>
                      </div>
                      <div className="mw-code-actions">
                        {onReference ? (
                          <button
                            type="button"
                            title="Ajouter le chemin au message"
                            onClick={() => {
                              onReference(script.path);
                              toast.success("Chemin ajouté à ton message.");
                            }}
                          >
                            <MessageSquarePlus size={14} />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          title="Copier le script"
                          disabled={!source || !!ambiguous}
                          onClick={() => void copyText(source ?? "")}
                        >
                          <Copy size={14} />
                        </button>
                      </div>
                    </div>
                    <div className="mw-code-body scrollbar-thin">
                      {ambiguous ? (
                        <p className="mw-code-msg">
                          Chemin ambigu. Donne un nom unique à chaque élément
                          dans Studio puis actualise.
                        </p>
                      ) : code.isError ? (
                        <p className="mw-code-msg">{code.error.message}</p>
                      ) : source !== undefined ? (
                        <LuauEditor
                          code={source}
                          maxHeightClass="max-h-none"
                          className="mw-luau"
                        />
                      ) : (
                        <div className="mw-code-loading">
                          <Loader2 size={17} className="animate-spin" />
                          Lecture du script…
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <StudioExplorer
                    nodes={nodes}
                    selected={selected}
                    onSelect={select}
                    onReference={onReference}
                    connect={connected ? undefined : onConnect}
                    refresh={
                      connected ? () => void hierarchy.refetch() : undefined
                    }
                    loading={hierarchy.isFetching}
                    error={hierarchy.error?.message}
                  />
                )}
              </div>
            ) : null}

            {tab === "journal" ? (
              <div className="mw-panel mw-panel-journal" role="tabpanel">
                <StudioJournal
                  activity={activity}
                  logs={connected ? (logs.data ?? []) : []}
                  offline={!connected}
                  failed={logs.isError}
                />
              </div>
            ) : null}
          </div>
        </aside>
        )}
      </div>
    </div>
  );
}

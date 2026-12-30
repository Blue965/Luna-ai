import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  Box,
  CheckCircle2,
  Code2,
  Copy,
  FileCode2,
  Filter,
  FolderTree,
  Loader2,
  Maximize2,
  Minimize2,
  PanelRight,
  RefreshCw,
  Search,
  Terminal,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import type { MissionActivity, StudioLogView } from "@/lib/types";
import { useLunaStore } from "@/hooks/use-luna-store";
import { LuauEditor } from "./luau-highlighter";
import { StudioExplorer } from "./studio-explorer";
import {
  copyText,
  isScript,
  parseHierarchy,
  type StudioObject,
} from "@/lib/studio-explorer";

interface Sample {
  tree: string;
  scripts: Record<string, string>;
  logs: StudioLogView[];
}
interface DeskProps {
  sample?: Sample;
  projectId?: string | number | null;
  connected?: boolean;
  busy?: boolean;
  connect?: () => void;
  onReference?: (path: string) => void;
  activity: MissionActivity[];
  header: ReactNode;
  main: ReactNode;
  assistant: ReactNode;
  status: ReactNode;
}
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

export function StudioJournal({
  activity,
  logs,
  offline,
  failed,
}: {
  activity: MissionActivity[];
  logs: StudioLogView[];
  offline: boolean;
  failed: boolean;
}) {
  const [tab, setTab] = useState<"activity" | "logs">("activity");
  const [errors, setErrors] = useState(false);
  const [search, setSearch] = useState(false);
  const [query, setQuery] = useState("");
  const rows =
    tab === "activity"
      ? activity.map((a) => ({
          id: a.id,
          at: a.createdAt,
          source: a.tool,
          message: a.label,
          detail: a.detail,
          status: a.status,
        }))
      : logs.map((l) => ({
          id: l.id,
          at: l.createdAt,
          source: l.source || l.level,
          message: l.message,
          detail: "",
          status: /error|warn/i.test(l.level) ? "error" : "info",
        }));
  const filtered = rows.filter(
    (r) =>
      (!errors || r.status === "error") &&
      [r.message, r.source, r.detail]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const empty =
    tab === "logs" && offline
      ? "Connecte Studio pour voir la console."
      : failed && tab === "logs"
        ? "Console indisponible. Nouvelle tentative automatique."
        : errors || query
          ? "Aucun résultat."
          : tab === "logs"
            ? "En attente de messages…"
            : "Les actions de Luna apparaîtront ici.";
  return (
    <section className="desk-journal">
      <div className="desk-bar">
        <button
          className="desk-tab"
          aria-pressed={tab === "activity"}
          onClick={() => setTab("activity")}
        >
          <Activity size={14} />
          Activité
        </button>
        <button
          className="desk-tab"
          aria-pressed={tab === "logs"}
          onClick={() => setTab("logs")}
        >
          <Terminal size={14} />
          Console
        </button>
        <span className="desk-spacer" />
        <button
          title="Rechercher dans le journal"
          aria-pressed={search}
          onClick={() => {
            setSearch(!search);
            setQuery("");
          }}
        >
          <Search size={14} />
        </button>
        <button
          title="Erreurs et avertissements uniquement"
          aria-pressed={errors}
          onClick={() => setErrors(!errors)}
        >
          <Filter size={14} />
        </button>
        <button
          title="Copier le journal filtré"
          disabled={!filtered.length}
          onClick={() =>
            void copyText(
              filtered
                .map((r) =>
                  [r.at, r.source, r.message, r.detail]
                    .filter(Boolean)
                    .join(" "),
                )
                .join("\n"),
            )
          }
        >
          <Copy size={14} />
        </button>
      </div>
      {search && (
        <input
          autoFocus
          className="desk-log-search"
          aria-label="Rechercher dans le journal"
          placeholder="Filtrer le journal…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      <div className="desk-logs scrollbar-thin">
        {!filtered.length && <p className="desk-empty">{empty}</p>}
        {filtered.reverse().map((row) => (
          <div key={row.id} className="desk-log" data-status={row.status}>
            <time>{row.at?.slice(11, 19) ?? "—"}</time>
            {row.status === "running" ? (
              <Loader2 className="animate-spin" />
            ) : row.status === "error" ? (
              <AlertTriangle />
            ) : row.status === "ok" ? (
              <CheckCircle2 />
            ) : (
              <Terminal />
            )}
            <div>
              {row.detail ? (
                <details>
                  <summary>{row.message}</summary>
                  <p>{row.detail}</p>
                </details>
              ) : (
                row.message
              )}
            </div>
            <small title={row.source}>{row.source}</small>
          </div>
        ))}
      </div>
    </section>
  );
}

export function StudioDesk({
  sample,
  projectId,
  connected = false,
  busy,
  connect,
  onReference,
  activity,
  header,
  main,
  assistant,
  status,
}: DeskProps) {
  const userId = useLunaStore((s) => s.user?.id);
  const [panel, setPanel] = useState("main");
  const [expanded, setExpanded] = useState(false);
  const [selectedId, setSelectedId] = useState(
    sample ? "Workspace/Vehicles/DriftCar:0" : "",
  );
  const [showCode, setShowCode] = useState(false);
  const live = connected && !sample;
  const hierarchy = useQuery({
    queryKey: ["hierarchy", userId, projectId],
    queryFn: () => readStudio("hierarchy"),
    enabled: live,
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
    enabled: live,
    refetchInterval: busy ? 2500 : 7500,
    retry: false,
    gcTime: 0,
  });
  const tree = sample?.tree ?? (live ? hierarchy.data : "") ?? "";
  const nodes = useMemo(() => parseHierarchy(tree), [tree]);
  const selected = nodes.find((n) => n.id === selectedId);
  const script = selected && isScript(selected) ? selected : undefined;
  // Le pont Studio résout chaque segment par nom. Une branche homonyme ne permet pas de cibler un script précis.
  const ambiguous =
    script &&
    [script.id, ...script.parents].some((id) => {
      const part = nodes.find((n) => n.id === id);
      return (
        part &&
        (part.name.includes("/") ||
          nodes.some((n) => n.id !== id && n.path === part.path))
      );
    });
  const code = useQuery({
    queryKey: ["source", userId, projectId, script?.path],
    queryFn: () => readStudio("script", script?.path),
    enabled: live && !!script && showCode && !ambiguous,
    retry: false,
    gcTime: 0,
  });
  const source = sample && script ? sample.scripts[script.path] : code.data;
  function select(node: StudioObject) {
    setSelectedId(node.id);
    setShowCode(isScript(node));
    if (isScript(node)) setPanel("main");
  }
  const title = sample ? "Scène" : "Conversation";
  return (
    <div className="desk" data-panel={panel} data-expanded={expanded}>
      <header className="desk-top">{header}</header>
      <div className="desk-mobile">
        {(
          [
            ["tree", "Projet", FolderTree],
            ["main", title, Box],
            ["side", sample ? "Luna" : "Suivi", PanelRight],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            aria-pressed={panel === id}
            onClick={() => setPanel(id)}
          >
            <Icon size={15} />
            {label}
          </button>
        ))}
      </div>
      <div className="desk-body">
        <StudioExplorer
          nodes={nodes}
          selected={selected}
          onSelect={select}
          onReference={
            onReference
              ? (path) => {
                  setPanel("main");
                  setShowCode(false);
                  onReference(path);
                }
              : undefined
          }
          connect={live ? undefined : connect}
          refresh={live ? () => void hierarchy.refetch() : undefined}
          loading={hierarchy.isFetching}
          error={hierarchy.error?.message}
        />
        <main className="desk-center">
          <div className="desk-bar">
            <button
              className="desk-tab"
              aria-pressed={!showCode || !script}
              onClick={() => setShowCode(false)}
            >
              <Box size={15} />
              {title}
            </button>
            {script ? (
              <button
                className="desk-tab"
                aria-pressed={showCode}
                onClick={() => setShowCode(true)}
              >
                <FileCode2 size={14} />
                <span className="truncate">{script.name}</span>
              </button>
            ) : (
              <button
                className="desk-tab"
                title="Ouvrir un script"
                onClick={() => {
                  const first =
                    nodes.find((n) => n.kind === "Script") ??
                    nodes.find(isScript);
                  if (first) select(first);
                  else setPanel("tree");
                }}
                disabled={!nodes.some(isScript)}
              >
                <Code2 size={15} />
                Script
              </button>
            )}
            <span className="desk-spacer" />
            {script && showCode && (
              <>
                {!sample && (
                  <button
                    title="Relire le script"
                    disabled={code.isFetching || ambiguous}
                    onClick={() => void code.refetch()}
                  >
                    <RefreshCw size={14} />
                  </button>
                )}
                <button
                  title="Copier le script"
                  disabled={!source || ambiguous}
                  onClick={() => void copyText(source ?? "")}
                >
                  <Copy size={14} />
                </button>
              </>
            )}
            <button
              title={expanded ? "Réduire la vue" : "Agrandir la vue"}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
          </div>
          <div className="desk-canvas" hidden={!!script && showCode}>
            {main}
          </div>
          {script && showCode && (
            <div className="desk-code scrollbar-thin">
              <p>{script.path}</p>
              {ambiguous ? (
                <p className="desk-error">
                  Chemin ambigu. Donne un nom unique à chaque élément dans
                  Studio puis actualise.
                </p>
              ) : code.isError ? (
                <p className="desk-error">{code.error.message}</p>
              ) : source !== undefined ? (
                <LuauEditor code={source} maxHeightClass="max-h-none" />
              ) : (
                <Loader2 className="m-4 animate-spin" />
              )}
            </div>
          )}
          <StudioJournal
            activity={activity}
            logs={sample?.logs ?? (live ? logs.data : []) ?? []}
            offline={!sample && !live}
            failed={logs.isError}
          />
        </main>
        <aside className="desk-side">{assistant}</aside>
      </div>
      <footer className="desk-status">{status}</footer>
    </div>
  );
}

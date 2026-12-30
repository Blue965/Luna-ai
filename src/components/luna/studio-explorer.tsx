import { useState } from "react";
import {
  Box,
  Boxes,
  CarFront,
  MessageSquarePlus,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  FileCode2,
  Folder,
  Globe,
  Layers,
  Lightbulb,
  Monitor,
  Music,
  Package,
  RefreshCw,
  Search,
  Server,
  User,
} from "lucide-react";
import { copyText, isScript, type StudioObject } from "@/lib/studio-explorer";

const icons: Record<string, typeof Box> = {
  Workspace: Globe,
  Folder,
  Lighting: Lightbulb,
  ServerScriptService: Server,
  ServerStorage: Package,
  StarterPlayer: User,
  StarterGui: Monitor,
  ScreenGui: Monitor,
  SoundService: Music,
  ReplicatedStorage: Boxes,
  Model: Layers,
};

export function StudioExplorer({
  nodes,
  selected,
  onSelect,
  onReference,
  refresh,
  loading,
  error,
  connect,
}: {
  nodes: StudioObject[];
  selected?: StudioObject;
  onSelect: (node: StudioObject) => void;
  onReference?: (path: string) => void;
  refresh?: () => void;
  loading: boolean;
  error?: string;
  connect?: () => void;
}) {
  const [query, setQuery] = useState("");
  const [folded, setFolded] = useState<string[]>([]);
  const filter = query.trim().toLowerCase();
  const matches = nodes.filter(
    (n) =>
      n.name.toLowerCase().includes(filter) ||
      n.kind.toLowerCase().includes(filter),
  );
  const included = new Set(matches.flatMap((n) => [n.id, ...n.parents]));
  const collapse = folded.length === 0;
  const serviceIcon = (node: StudioObject) =>
    node.name === "DriftCar"
      ? CarFront
      : isScript(node)
        ? FileCode2
        : (icons[node.kind] ?? Box);
  return (
    <aside className="desk-explorer">
      <div className="desk-heading">
        Explorateur
        <span className="desk-spacer" />
        {refresh && (
          <button
            title="Actualiser l’explorateur"
            disabled={loading}
            onClick={refresh}
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
        )}
        <button
          title={collapse ? "Tout réduire" : "Tout développer"}
          disabled={!!filter || !nodes.length}
          onClick={() =>
            setFolded(
              collapse ? nodes.filter((n) => n.folder).map((n) => n.id) : [],
            )
          }
        >
          {collapse ? (
            <ChevronsDownUp size={16} />
          ) : (
            <ChevronsUpDown size={16} />
          )}
        </button>
      </div>
      <label className="desk-search">
        <Search size={14} />
        <input
          type="search"
          aria-label="Filtrer les objets"
          placeholder="Rechercher…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="desk-tree scrollbar-thin">
        {connect ? (
          <div className="desk-empty">
            Connecte Studio dans Luna Desktop pour explorer les objets de ton jeu.
            <button className="desk-action" onClick={connect}>
              Connecter Studio
            </button>
          </div>
        ) : (
          <>
            {error && (
              <p role="alert" className="desk-error">
                {error}
              </p>
            )}
            {!included.size && !error && (
              <p className="desk-empty">
                {loading ? "Lecture du projet…" : "Aucun objet trouvé"}
              </p>
            )}
            {nodes.map((node) => {
              if (
                !included.has(node.id) ||
                (!filter && node.parents.some((id) => folded.includes(id)))
              )
                return null;
              const Icon = serviceIcon(node);
              const closed = !filter && folded.includes(node.id);
              return (
                <div
                  key={node.id}
                  className="desk-node"
                  data-active={selected?.id === node.id}
                  style={{ paddingLeft: 6 + node.depth * 14 }}
                >
                  {node.folder ? (
                    <button
                      disabled={!!filter}
                      aria-expanded={!closed}
                      aria-label={
                        (closed ? "Développer " : "Réduire ") + node.name
                      }
                      onClick={() =>
                        setFolded(
                          closed
                            ? folded.filter((id) => id !== node.id)
                            : [...folded, node.id],
                        )
                      }
                    >
                      <ChevronRight
                        size={13}
                        style={{ transform: closed ? "" : "rotate(90deg)" }}
                      />
                    </button>
                  ) : (
                    <span />
                  )}
                  <button title={node.path} onClick={() => onSelect(node)}>
                    <Icon
                      size={15}
                      data-kind={isScript(node) ? "Script" : node.kind}
                    />
                    <span>{node.name}</span>
                  </button>
                </div>
              );
            })}
            {nodes.length >= 420 && (
              <p className="desk-empty">Aperçu limité : Studio non connecté.</p>
            )}
          </>
        )}
      </div>
      <div className="desk-inspect">
        <div className="desk-heading">
          Propriétés
          <span className="desk-spacer" />
          {selected && onReference && (
            <button
              title="Ajouter le chemin au message"
              onClick={() => onReference(selected.path)}
            >
              <MessageSquarePlus size={15} />
            </button>
          )}
          {selected && (
            <button
              title="Copier le chemin"
              onClick={() => void copyText(selected.path)}
            >
              <Copy size={14} />
            </button>
          )}
        </div>
        {selected ? (
          <dl>
            {[
              ["Nom", selected.name],
              ["Classe", selected.kind],
              ["Parent", selected.path.split("/").at(-2) ?? "game"],
            ].map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd title={value}>{value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="desk-empty">Sélectionne un objet.</p>
        )}
      </div>
    </aside>
  );
}

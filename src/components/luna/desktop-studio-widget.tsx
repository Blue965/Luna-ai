import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  CircleAlert,
  Loader2,
  MonitorPlay,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  isLunaDesktop,
  normalizeDesktopError,
  probeStudio,
  type StudioSnapshot,
} from "@/lib/desktop-bridge";

type BridgeState = "idle" | "loading" | "connected" | "error";

export function DesktopStudioWidget() {
  const [desktop, setDesktop] = useState(false);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<BridgeState>("idle");
  const [snapshot, setSnapshot] = useState<StudioSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    setDesktop(isLunaDesktop());
    return () => {
      mounted.current = false;
    };
  }, []);

  const check = useCallback(async () => {
    if (!isLunaDesktop()) return;
    const current = ++requestId.current;
    setStatus("loading");
    setError(null);
    try {
      const result = await probeStudio();
      if (!mounted.current || current !== requestId.current) return;
      setSnapshot(result);
      setStatus(result.connected ? "connected" : "error");
      if (!result.connected) {
        setError("Le pont MCP de Studio n'a pas répondu comme prévu.");
      }
    } catch (probeError) {
      if (!mounted.current || current !== requestId.current) return;
      setSnapshot(null);
      setStatus("error");
      setError(normalizeDesktopError(probeError));
    }
  }, []);

  useEffect(() => {
    if (!desktop) return;
    void check();
  }, [desktop, check]);

  if (!desktop) return null;

  const loading = status === "loading";
  const connected = status === "connected" && snapshot !== null;
  const dotClass = loading
    ? "is-loading"
    : connected
      ? "is-connected"
      : status === "error"
        ? "is-error"
        : "";
  const summary = loading
    ? "Connexion à Studio…"
    : connected
      ? "Studio connecté via MCP"
      : status === "error"
        ? "Studio non joignable"
        : "Luna Desktop";

  return (
    <div className="desktop-bridge" data-open={open ? "true" : "false"}>
      {open ? (
        <section
          className="desktop-bridge-panel"
          aria-label="Pont MCP Luna Desktop"
        >
          <div className="desktop-bridge-panel-head">
            <div className="desktop-bridge-panel-title">
              <span className="desktop-bridge-logo" aria-hidden="true">
                <MonitorPlay size={15} />
              </span>
              <div>
                <strong>Luna Desktop</strong>
                <small>Pont MCP local · lecture seule</small>
              </div>
            </div>
            <button
              type="button"
              className="desktop-bridge-icon-btn"
              onClick={() => setOpen(false)}
              aria-label="Fermer le panneau Luna Desktop"
            >
              <X size={14} />
            </button>
          </div>

          {connected && snapshot ? (
            <>
              <dl className="desktop-bridge-meta">
                <div>
                  <dt>Serveur</dt>
                  <dd>
                    {snapshot.serverName}
                    {snapshot.serverVersion ? ` ${snapshot.serverVersion}` : ""}
                  </dd>
                </div>
                <div>
                  <dt>Protocole</dt>
                  <dd>{snapshot.protocolVersion}</dd>
                </div>
                <div>
                  <dt>Outils</dt>
                  <dd>{snapshot.tools.length} disponibles</dd>
                </div>
                <div>
                  <dt>Sécurité</dt>
                  <dd>Lecture seule</dd>
                </div>
              </dl>

              <p
                className="desktop-bridge-launcher"
                title={snapshot.launcherPath}
              >
                {snapshot.launcherPath}
              </p>

              <div className="desktop-bridge-tools-head">
                <span>Outils exposés par Studio</span>
                <span>{snapshot.tools.length}</span>
              </div>
              <ul className="desktop-bridge-tools scrollbar-thin">
                {snapshot.tools.map((tool) => (
                  <li key={tool.name}>
                    <div>
                      <strong>{tool.title || tool.name}</strong>
                      <code>{tool.name}</code>
                    </div>
                    <span
                      className={
                        tool.readOnly
                          ? "is-readonly"
                          : tool.destructive
                            ? "is-destructive"
                            : "is-write"
                      }
                    >
                      {tool.readOnly
                        ? "Lecture"
                        : tool.destructive
                          ? "Destructif"
                          : "Écriture"}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="desktop-bridge-foot">
                <ShieldCheck size={13} />
                Aucun outil n'est exécuté : le pont vérifie seulement la
                connexion et la liste des outils.
              </p>
            </>
          ) : null}

          {status === "error" && error ? (
            <div className="desktop-bridge-error" role="alert">
              <div className="desktop-bridge-error-title">
                <CircleAlert size={15} />
                <strong>Impossible de joindre le MCP de Roblox Studio</strong>
              </div>
              <p>{error}</p>
              <ol>
                <li>
                  Ouvre la dernière version de Roblox Studio avec un lieu
                  chargé.
                </li>
                <li>
                  Dans Studio :{" "}
                  <strong>Assistant → … → Manage MCP Servers</strong>.
                </li>
                <li>
                  Active <strong>Enable Studio as MCP server</strong>, puis
                  revérifie.
                </li>
              </ol>
            </div>
          ) : null}

          {loading && !snapshot ? (
            <div className="desktop-bridge-loading">
              <Loader2 size={15} className="animate-spin" />
              Lancement du pont MCP local et lecture des outils…
            </div>
          ) : null}

          <div className="desktop-bridge-actions">
            <button
              type="button"
              className="desktop-bridge-retry"
              onClick={() => void check()}
              disabled={loading}
            >
              {loading ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <RefreshCw size={13} />
              )}
              Revérifier la connexion
            </button>
          </div>
        </section>
      ) : null}

      <div className="desktop-bridge-pill">
        <button
          type="button"
          className="desktop-bridge-toggle"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          title="Pont MCP Luna Desktop"
        >
          <span
            className={`desktop-bridge-dot ${dotClass}`}
            aria-hidden="true"
          />
          <span className="desktop-bridge-summary">{summary}</span>
          {snapshot ? (
            <span className="desktop-bridge-badge">
              {snapshot.tools.length} outils
            </span>
          ) : null}
          <ChevronDown
            size={13}
            className="desktop-bridge-chevron"
            aria-hidden="true"
          />
        </button>
        <button
          type="button"
          className="desktop-bridge-refresh"
          onClick={() => void check()}
          disabled={loading}
          aria-label="Revérifier la connexion à Roblox Studio"
        >
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
        </button>
      </div>
    </div>
  );
}

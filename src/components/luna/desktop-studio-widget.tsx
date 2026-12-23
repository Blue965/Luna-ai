import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  CircleAlert,
  Loader2,
  MonitorPlay,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  isLunaDesktop,
  normalizeDesktopError,
  probeStudio,
  type StudioSnapshot,
} from "@/lib/desktop-bridge";
import {
  getDesktopStudioBridge,
  type DesktopBridgeState,
} from "@/lib/desktop-studio-bridge";

type BridgeState = "idle" | "loading" | "connected" | "error";

export interface DesktopStudioWidgetProps {
  signedIn?: boolean;
}

const PHASE_LABEL: Record<DesktopBridgeState["phase"], string> = {
  inactive: "Pont inactif",
  starting: "Démarrage du pont…",
  connecting: "Synchronisation avec Studio…",
  online: "Luna pilote Studio via le pont desktop",
  error: "Pont interrompu",
  unauthorized: "Connexion Luna requise",
};

export function DesktopStudioWidget({
  signedIn = false,
}: DesktopStudioWidgetProps) {
  const [desktop, setDesktop] = useState(false);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<BridgeState>("idle");
  const [snapshot, setSnapshot] = useState<StudioSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bridgeState, setBridgeState] = useState<DesktopBridgeState>(() =>
    getDesktopStudioBridge().getState(),
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const requestId = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    setDesktop(isLunaDesktop());
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const bridge = getDesktopStudioBridge();
    const unsubscribe = bridge.subscribe((next) => setBridgeState(next));
    if (isLunaDesktop() && signedIn) bridge.start();
    else bridge.stop();
    return () => {
      unsubscribe();
      bridge.stop();
    };
  }, [signedIn]);

  const review = bridgeState.review;
  const reviewId = review?.commandId ?? null;

  useEffect(() => {
    if (reviewId) setOpen(true);
  }, [reviewId]);

  useEffect(() => {
    if (!reviewId) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [reviewId]);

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

  const bridge = getDesktopStudioBridge();
  const loading = status === "loading";
  const connected = status === "connected" && snapshot !== null;
  const bridgeOnline = bridgeState.phase === "online";
  const bridgeError =
    bridgeState.error && bridgeState.phase !== "online" ? bridgeState.error : null;
  const dotClass = review
    ? "is-loading"
    : error
      ? "is-error"
      : bridgeError
        ? "is-error"
        : loading || (signedIn && !bridgeOnline)
          ? "is-loading"
          : connected
            ? "is-connected"
            : status === "error"
              ? "is-error"
              : "";
  const summary = review
    ? "Confirmation Studio requise"
    : bridgeOnline && connected
      ? "Studio connecté · pont actif"
      : loading
        ? "Connexion à Studio…"
        : connected
          ? "Studio connecté via MCP"
          : status === "error"
            ? "Studio non joignable"
            : "Luna Desktop";

  const bridgeDetail = bridgeOnline
    ? `${bridgeState.placeName ?? "Lieu ouvert"}${bridgeState.pairingCode ? ` · code ${bridgeState.pairingCode}` : ""} · ${bridgeState.executedCount} commande${bridgeState.executedCount === 1 ? "" : "s"}`
    : PHASE_LABEL[bridgeState.phase];

  const remainingSec = review
    ? Math.max(0, Math.ceil((review.deadline - nowMs) / 1000))
    : 0;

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
                <small>Pont MCP local · plan + confirmation locale</small>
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

          {review ? (
            <div className="desktop-bridge-review" role="alertdialog" aria-label="Confirmation d'exécution Luau">
              <div className="desktop-bridge-review-head">
                <ShieldAlert size={16} />
                <div>
                  <strong>Exécution Luau — confirmation locale</strong>
                  <small>
                    {review.description} · expire dans {remainingSec} s
                  </small>
                </div>
              </div>
              <pre className="desktop-bridge-review-code scrollbar-thin">
                <code>{review.code}</code>
              </pre>
              <p className="desktop-bridge-review-note">
                Relis le code exact avant d'autoriser. Rien ne s'exécute sans
                ton accord ; chaque commande n'est tentée qu'une seule fois.
              </p>
              <div className="desktop-bridge-review-actions">
                <button
                  type="button"
                  className="desktop-bridge-review-refuse"
                  onClick={() => bridge.refuseReview(review.commandId)}
                >
                  Refuser
                </button>
                <button
                  type="button"
                  className="desktop-bridge-review-approve"
                  onClick={() => bridge.approveReview(review.commandId)}
                >
                  <Check size={14} />
                  Autoriser et exécuter
                </button>
              </div>
            </div>
          ) : null}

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
                  <dt>Pont Luna</dt>
                  <dd>
                    {bridgeOnline
                      ? `En ligne · ${bridgeState.logsSent} logs`
                      : PHASE_LABEL[bridgeState.phase]}
                  </dd>
                </div>
              </dl>

              <p
                className="desktop-bridge-launcher"
                title={snapshot.launcherPath}
              >
                {snapshot.launcherPath}
              </p>

              <div className="desktop-bridge-sync" data-phase={bridgeState.phase}>
                <span
                  className={`desktop-bridge-dot ${
                    bridgeOnline ? "is-connected" : bridgeState.error ? "is-error" : "is-loading"
                  }`}
                  aria-hidden="true"
                />
                <div>
                  <strong>{PHASE_LABEL[bridgeState.phase]}</strong>
                  <small>{bridgeDetail}</small>
                </div>
              </div>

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
                Les mutations Studio passent par un plan accepté ; le Luau libre
                exige toujours ta confirmation locale ici.
              </p>
            </>
          ) : null}

          {bridgeError ? (
            <div className="desktop-bridge-error" role="alert">
              <div className="desktop-bridge-error-title">
                <CircleAlert size={15} />
                <strong>Pont Luna Desktop</strong>
              </div>
              <p>{bridgeError}</p>
            </div>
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
          {review ? (
            <span className="desktop-bridge-badge is-review">À confirmer</span>
          ) : snapshot ? (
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

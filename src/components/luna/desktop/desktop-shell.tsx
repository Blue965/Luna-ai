import { useClerk } from "@clerk/tanstack-react-start";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Hammer,
  Loader2,
  LogOut,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Stethoscope,
  Trash2,
  Wand2,
} from "lucide-react";
import { differenceInCalendarDays, isToday, isYesterday } from "date-fns";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import { useLunaStore } from "@/hooks/use-luna-store";
import { LunaMark } from "@/components/luna/logo";
import { UserAvatar } from "@/components/luna/user-avatar";
import { DesktopStudioWidget } from "@/components/luna/desktop-studio-widget";
import { CreditsPill } from "@/components/luna/credits-pill";
import { ModelBrandIcon } from "@/components/luna/model-brand-icon";
import { creditsStatus } from "@/lib/credits";
import { isChatGptModelId } from "@/lib/chatgpt-models";
import { isLunaDesktop } from "@/lib/desktop-bridge";
import { CHATGPT_STATUS_EVENT, chatGptStatus, DesktopUpdateRequired, openChatGptUsage } from "@/lib/desktop-chatgpt";
import { DESKTOP_DOWNLOAD_URL } from "@/lib/desktop-download";
import { MissionView } from "@/components/luna/views/mission-view";
import { CreationsView } from "@/components/luna/views/creations-view";
import { AtelierView } from "@/components/luna/views/atelier-view";
import { CliniqueView } from "@/components/luna/views/clinique-view";
import { ParametresView } from "@/components/luna/views/parametres-view";
import type { ConversationSummary, UserProfile, ViewId } from "@/lib/types";

const DESKTOP_VIEWS: ViewId[] = [
  "mission",
  "creations",
  "atelier",
  "clinique",
  "parametres",
];

interface DesktopNavItem {
  id: ViewId;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}

const NAV_ITEMS: DesktopNavItem[] = [
  { id: "mission", label: "Chat Luna", icon: MessageSquare },
  { id: "creations", label: "Créations visuelles", icon: Wand2 },
  { id: "atelier", label: "Atelier Luau", icon: Hammer },
  { id: "clinique", label: "Clinique du code", icon: Stethoscope },
];

function isDesktopView(view: ViewId): boolean {
  return (DESKTOP_VIEWS as string[]).includes(view);
}

function normalizeTitle(value: string) {
  return value.trim().normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr");
}

function groupConversations(items: ConversationSummary[]) {
  const groups = [
    { label: "Aujourd'hui", items: [] as ConversationSummary[] },
    { label: "Hier", items: [] as ConversationSummary[] },
    { label: "7 derniers jours", items: [] as ConversationSummary[] },
    { label: "Plus tôt", items: [] as ConversationSummary[] },
  ];
  const now = new Date();
  for (const item of items) {
    const date = new Date(item.updatedAt);
    if (Number.isNaN(date.getTime())) {
      groups[3].items.push(item);
    } else if (isToday(date)) {
      groups[0].items.push(item);
    } else if (isYesterday(date)) {
      groups[1].items.push(item);
    } else if (differenceInCalendarDays(now, date) < 7) {
      groups[2].items.push(item);
    } else {
      groups[3].items.push(item);
    }
  }
  return groups.filter((group) => group.items.length > 0);
}

export function DesktopShell({ user, onProjectChange }: { user: UserProfile; onProjectChange: (name: string) => void }) {
  const [planReady, setPlanReady] = useState(false);
  const [needsUpdate, setNeedsUpdate] = useState(false);
  const planSelected = isChatGptModelId(user.preferences.builtinModel ?? "");
  useEffect(() => {
    if (!isLunaDesktop()) {
      setPlanReady(false);
      return;
    }
    let current = true;
    async function refresh() {
      try {
        const status = await chatGptStatus();
        const active = status?.accounts.find(account => account.key === status.activeKey);
        if (current) {
          setPlanReady(Boolean(active?.connected && active.planEnabled));
          setNeedsUpdate(false);
        }
      } catch (error) {
        if (current) {
          setPlanReady(false);
          setNeedsUpdate(error instanceof DesktopUpdateRequired);
        }
      }
    }
    void refresh();
    window.addEventListener(CHATGPT_STATUS_EVENT, refresh);
    return () => {
      current = false;
      window.removeEventListener(CHATGPT_STATUS_EVENT, refresh);
    };
  }, [user.id]);
  const { signOut } = useClerk();
  const storeView = useLunaStore((s) => s.view);
  const setView = useLunaStore((s) => s.setView);
  const tab: ViewId = isDesktopView(storeView) ? storeView : "mission";

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const historySearch = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [chatKey, setChatKey] = useState(0);

  const loadConversations = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const response = await apiFetch("/api/history?assistant=mission&limit=60");
      if (!response.ok) throw new Error("history");
      const data = (await response.json()) as ConversationSummary[];
      setConversations(Array.isArray(data) ? data : []);
      setHistoryError(false);
    } catch {
      setHistoryError(true);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isDesktopView(useLunaStore.getState().view)) setView("mission");
  }, [setView]);

  useEffect(() => {
    void loadConversations();
    const onFocus = () => void loadConversations();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loadConversations]);

  const newConversation = useCallback(() => {
    useLunaStore.setState({ missionId: null, missionSeed: null });
    setActiveId(null);
    setChatKey((key) => key + 1);
    setView("mission");
  }, [setView]);

  const selectConversation = useCallback(
    (id: string) => {
      useLunaStore.setState({ missionId: id, missionSeed: null });
      setActiveId(id);
      setChatKey((key) => key + 1);
      setView("mission");
    },
    [setView],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && historySearch.current) {
        event.preventDefault();
        historySearch.current.focus();
        historySearch.current.select();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        newConversation();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [newConversation]);

  const handleConversation = useCallback(
    (conversationId: string) => {
      setActiveId((current) =>
        current === conversationId ? current : conversationId,
      );
      void loadConversations();
      window.setTimeout(() => void loadConversations(), 1400);
    },
    [loadConversations],
  );

  const deleteConversation = useCallback(
    async (id: string, event: React.MouseEvent) => {
      event.stopPropagation();
      if (!window.confirm("Supprimer cette conversation ?")) return;
      try {
        const response = await apiFetch(`/api/history/${id}`, {
          method: "DELETE",
        });
        if (!response.ok) throw new Error("delete");
        toast.success("Conversation supprimée.");
        if (activeId === id) {
          useLunaStore.setState({ missionId: null, missionSeed: null });
          setActiveId(null);
          setChatKey((key) => key + 1);
        }
        void loadConversations();
      } catch {
        toast.error("Impossible de supprimer la conversation.");
      }
    },
    [activeId, loadConversations],
  );

  const logout = useCallback(async () => {
    try {
      await signOut({ redirectUrl: "/desktop" });
      useLunaStore.getState().setUser(null);
      toast.success("Déconnexion réussie.");
    } catch {
      toast.error("Échec de la déconnexion.");
    }
  }, [signOut]);

  const groups = useMemo(() => {
    const query = normalizeTitle(search);
    return groupConversations(conversations.filter((item) =>
      normalizeTitle(item.title || "Nouvelle conversation").includes(query),
    ));
  }, [conversations, search]);

  const renderMain = () => {
    if (tab === "creations") {
      return (
        <div className="dt-view scrollbar-thin">
          <CreationsView />
        </div>
      );
    }
    if (tab === "atelier") {
      return (
        <div className="dt-view scrollbar-thin">
          <AtelierView />
        </div>
      );
    }
    if (tab === "clinique") {
      return (
        <div className="dt-view scrollbar-thin">
          <CliniqueView />
        </div>
      );
    }
    if (tab === "parametres") {
      return (
        <div className="dt-view scrollbar-thin">
          <ParametresView />
        </div>
      );
    }
    return (
      <MissionView
        key={`${chatKey}-${user.id}`}
        desktop
        onProjectChange={onProjectChange}
        startFresh={activeId === null}
        onConversation={handleConversation}
        onMenu={() => undefined}
      />
    );
  };

  return (
    <div className="dt">
      <aside className="dt-sidebar" aria-label="Navigation de Luna Desktop">
        <div className="dt-sidebar-top">
          <button
            type="button"
            className="dt-brand"
            onClick={newConversation}
            aria-label="Luna Desktop — nouvelle conversation"
          >
            <span className="dt-brand-mark">
              <LunaMark className="size-6" />
            </span>
            <span className="dt-brand-copy">
              <strong>
                Luna <em>AI</em>
              </strong>
              <small>Desktop</small>
            </span>
          </button>

          <button type="button" className="dt-new" onClick={newConversation}>
            <Plus size={16} />
            <span>Nouvelle conversation</span>
            <kbd>Ctrl N</kbd>
          </button>
        </div>

        <nav className="dt-nav" aria-label="Outils Luna">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`dt-nav-item${tab === item.id ? " is-active" : ""}`}
              aria-current={tab === item.id ? "page" : undefined}
              onClick={() => setView(item.id)}
            >
              <item.icon size={16} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <section className="dt-conv-section" aria-label="Conversations">
          <div className="dt-conv-head">
            <span>Conversations</span>
            <button
              type="button"
              className="dt-conv-refresh"
              onClick={() => void loadConversations()}
              aria-label="Actualiser les conversations"
              title="Actualiser les conversations"
            >
              <RefreshCw
                size={12}
                className={historyLoading ? "is-spinning" : undefined}
              />
            </button>
          </div>
          {conversations.length > 0 && (
            <label className="dt-history-search">
              <Search size={15} aria-hidden="true" />
              <input
                ref={historySearch}
                type="search"
                aria-label="Filtrer les conversations récentes"
                aria-keyshortcuts="Control+k Meta+k"
                placeholder="Rechercher…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setSearch("");
                }}
              />
              <kbd aria-hidden="true">Ctrl K</kbd>
            </label>
          )}
          <div className="dt-conv-list scrollbar-thin">
            {historyLoading && conversations.length === 0 ? (
              <div className="dt-conv-empty">
                <Loader2 size={13} className="is-spinning" />
                Chargement des conversations…
              </div>
            ) : historyError && conversations.length === 0 ? (
              <div className="dt-conv-empty">
                Impossible de charger l&apos;historique.
                <button
                  type="button"
                  onClick={() => void loadConversations()}
                >
                  Réessayer
                </button>
              </div>
            ) : conversations.length === 0 ? (
              <div className="dt-conv-empty">
                Tes conversations avec Luna apparaîtront ici.
              </div>
            ) : groups.length === 0 ? (
              <div className="dt-conv-empty" role="status">
                Aucun titre correspondant.
                <button type="button" onClick={() => setSearch("")}>Effacer le filtre</button>
              </div>
            ) : (
              groups.map((group) => (
                <div key={group.label} className="dt-conv-group">
                  <div className="dt-conv-group-label">{group.label}</div>
                  {group.items.map((item) => {
                    const active = item.id === activeId;
                    return (
                      <div
                        key={item.id}
                        className={`dt-conv-item${active ? " is-active" : ""}`}
                      >
                        <button
                          type="button"
                          className="dt-conv-open"
                          onClick={() => selectConversation(item.id)}
                          title={item.title || "Nouvelle conversation"}
                          aria-current={active ? "page" : undefined}
                        >
                          <span>{item.title || "Nouvelle conversation"}</span>
                        </button>
                        <button
                          type="button"
                          className="dt-conv-delete"
                          onClick={(event) =>
                            void deleteConversation(item.id, event)
                          }
                          aria-label={`Supprimer ${item.title || "la conversation"}`}
                          title="Supprimer la conversation"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </section>

        <div className="dt-sidebar-foot">
          <div className="dt-sidebar-status">
            {needsUpdate && (
              <a className="text-xs underline" href={DESKTOP_DOWNLOAD_URL} target="_blank" rel="noreferrer">
                Mettre à jour Luna Desktop pour ChatGPT
              </a>
            )}
            <CreditsPill credits={creditsStatus(user.preferences.credits)} />
            {tab === "mission" && planSelected && planReady && (
              <span className="mwx-chatgpt-usage">
                <ModelBrandIcon brand="openai" size={14} />
                <span>Using ChatGPT plan</span>
                <button type="button" className="mwx-chatgpt-manage" onClick={() => void openChatGptUsage()}>
                  Manage usage
                </button>
              </span>
            )}
            <DesktopStudioWidget signedIn />
          </div>
          <div className="dt-account">
            <UserAvatar
              username={user.username}
              avatarUrl={user.avatarUrl}
              avatarColor={user.avatarColor}
              size={34}
            />
            <div className="dt-account-info">
              <strong>{user.username}</strong>
              <span>{user.email ?? "Compte Luna"}</span>
            </div>
            <button
              type="button"
              className="dt-account-btn"
              onClick={() => setView("parametres")}
              aria-label="Ouvrir les paramètres"
              title="Paramètres"
            >
              <Settings size={15} />
            </button>
            <button
              type="button"
              className="dt-account-btn is-danger"
              onClick={() => void logout()}
              aria-label="Se déconnecter"
              title="Se déconnecter"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      <main className="dt-main">{renderMain()}</main>

    </div>
  );
}

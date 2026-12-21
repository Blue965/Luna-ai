import { useClerk } from "@clerk/tanstack-react-start";
import { useEffect, useState } from "react";
import {
  Bot,
  Gamepad2,
  Hammer,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Settings,
  Stethoscope,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { LunaLogo } from "@/components/luna/logo";
import { UserAvatar } from "@/components/luna/user-avatar";
import { DashboardView } from "@/components/luna/views/dashboard-view";
import { MissionView } from "@/components/luna/views/mission-view";
import { CreationsView } from "@/components/luna/views/creations-view";
import { AtelierView } from "@/components/luna/views/atelier-view";
import { CliniqueView } from "@/components/luna/views/clinique-view";
import { GameplayView } from "@/components/luna/views/gameplay-view";
import { HistoriqueView } from "@/components/luna/views/historique-view";
import { ParametresView } from "@/components/luna/views/parametres-view";
import { useLunaStore } from "@/hooks/use-luna-store";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { ViewId } from "@/lib/types";

interface NavItem {
  id: ViewId;
  label: string;
  icon: React.ComponentType<{ className?: string; size?: number }>;
}

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "Espace de travail",
    items: [
      { id: "dashboard", label: "Vue d’ensemble", icon: LayoutDashboard },
      { id: "mission", label: "Agent Luna", icon: Bot },
      { id: "creations", label: "Créations visuelles", icon: Wand2 },
    ],
  },
  {
    label: "Outils",
    items: [
      { id: "atelier", label: "Atelier Luau", icon: Hammer },
      { id: "clinique", label: "Clinique du code", icon: Stethoscope },
      { id: "economie", label: "Gameplay & économie", icon: Gamepad2 },
    ],
  },
  {
    label: "Compte",
    items: [{ id: "historique", label: "Historique", icon: History }],
  },
];

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { signOut } = useClerk();
  const view = useLunaStore((s) => s.view);
  const setView = useLunaStore((s) => s.setView);
  const user = useLunaStore((s) => s.user);

  const logout = async () => {
    try {
      await signOut({ redirectUrl: "/" });
      useLunaStore.getState().setUser(null);
      toast.success("Déconnexion réussie.");
    } catch {
      toast.error("Échec de la déconnexion.");
    }
  };

  const go = (next: ViewId) => {
    setView(next);
    onNavigate?.();
  };

  return (
    <div className="workspace-sidebar-inner">
      <button
        className="workspace-brand"
        onClick={() => go("dashboard")}
        aria-label="Aller au tableau de bord"
      >
        <LunaLogo />
      </button>

      <button
        className="workspace-new-mission"
        onClick={() => {
          useLunaStore.setState({ missionId: null, missionSeed: null });
          go("mission");
        }}
      >
        <Plus size={16} />
        Nouvelle mission
      </button>

      <nav aria-label="Navigation principale">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="workspace-nav-group">
            <small>{group.label}</small>
            {group.items.map((item) => (
              <button
                key={item.id}
                onClick={() => go(item.id)}
                className={cn(view === item.id && "active")}
                aria-current={view === item.id ? "page" : undefined}
              >
                <item.icon size={17} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>

      <div className="workspace-sidebar-bottom">
        <button
          className={cn(
            "workspace-settings",
            view === "parametres" && "active",
          )}
          onClick={() => go("parametres")}
        >
          <Settings size={17} />
          <span>Paramètres</span>
        </button>
        {user ? (
          <div className="workspace-user-mini">
            <UserAvatar
              username={user.username}
              avatarUrl={user.avatarUrl}
              avatarColor={user.avatarColor}
              size={34}
            />
            <div>
              <strong>{user.username}</strong>
              <span>{user.email ?? "Compte Luna"}</span>
            </div>
            <button onClick={() => void logout()} aria-label="Se déconnecter">
              <LogOut size={15} />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function AppShell() {
  const view = useLunaStore((s) => s.view);
  const setView = useLunaStore((s) => s.setView);
  const user = useLunaStore((s) => s.user);
  const setUser = useLunaStore((s) => s.setUser);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    if (!user && view !== "landing") {
      setUser(null);
      setView("landing");
    }
  }, [user, view, setView, setUser]);

  const renderView = () => {
    switch (view) {
      case "dashboard":
        return <DashboardView />;
      case "creations":
        return <CreationsView />;
      case "atelier":
        return <AtelierView />;
      case "clinique":
        return <CliniqueView />;
      case "economie":
        return <GameplayView />;
      case "historique":
        return <HistoriqueView />;
      case "parametres":
        return <ParametresView />;
      default:
        return <DashboardView />;
    }
  };

  if (view === "mission")
    return (
      <>
        <MissionView key={user?.id} onMenu={() => setMobileNavOpen(true)} />
        <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
          <SheetContent side="left" className="workspace-mobile-sheet">
            <SheetTitle className="sr-only">Navigation Luna AI</SheetTitle>
            <SidebarContent onNavigate={() => setMobileNavOpen(false)} />
          </SheetContent>
        </Sheet>
      </>
    );
  return (
    <div className="luna-workspace">
      <aside className="workspace-sidebar">
        <SidebarContent />
      </aside>

      <div className="workspace-main">
        <header className="workspace-mobile-header">
          <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Ouvrir la navigation"
              >
                <Menu size={20} />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="workspace-mobile-sheet">
              <SheetTitle className="sr-only">Navigation Luna AI</SheetTitle>
              <SidebarContent onNavigate={() => setMobileNavOpen(false)} />
            </SheetContent>
          </Sheet>
          <LunaLogo />
        </header>
        <main>{renderView()}</main>
      </div>
    </div>
  );
}

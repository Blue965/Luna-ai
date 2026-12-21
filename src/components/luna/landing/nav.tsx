import { useState } from "react";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { LunaLogo } from "../logo";
import { useLunaStore } from "@/hooks/use-luna-store";

export function LandingNav() {
  const open = useLunaStore((s) => s.setAuthDialogOpen);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="roblox-nav">
      <nav className="luna-width" aria-label="Navigation principale">
        <a href="#" aria-label="Accueil Luna AI">
          <LunaLogo className="text-lg" markClassName="size-8" />
        </a>
        <div className="roblox-nav-links">
          <a href="#missions">Missions</a>
          <a href="#fonctionnalites">Pouvoirs</a>
          <a href="#pipeline">Comment ça marche</a>
        </div>
        <div className="roblox-nav-actions">
          <span><i /> Luna est prête</span>
          <button onClick={() => open(true)}>
            Entrer dans Luna <ArrowUpRight size={15} />
          </button>
        </div>
        <button
          className="roblox-menu-toggle"
          onClick={() => setMobileOpen((value) => !value)}
          aria-label="Ouvrir le menu"
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </nav>
      {mobileOpen ? (
        <div className="roblox-mobile-menu">
          <a href="#missions" onClick={() => setMobileOpen(false)}>Missions</a>
          <a href="#fonctionnalites" onClick={() => setMobileOpen(false)}>Pouvoirs</a>
          <a href="#pipeline" onClick={() => setMobileOpen(false)}>Comment ça marche</a>
          <button onClick={() => open(true)}>Entrer dans Luna <ArrowUpRight size={15} /></button>
        </div>
      ) : null}
    </header>
  );
}

import { useState } from "react";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { LunaLogo } from "../logo";
import { useLunaStore } from "@/hooks/use-luna-store";

export function LandingNav() {
  const open = useLunaStore((s) => s.setAuthDialogOpen);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="luna-nav">
      <nav className="luna-width" aria-label="Navigation principale">
        <a href="#" aria-label="Accueil Luna AI">
          <LunaLogo className="text-lg" markClassName="size-8" />
        </a>

        <div className="luna-nav-links">
          <a href="#fonctionnalites">Agent</a>
          <a href="#missions">Missions</a>
          <a href="#pipeline">Pipeline</a>
          <a href="#comment-ca-marche">Comment ça marche</a>
        </div>

        <div className="luna-nav-actions">
          <span className="luna-nav-status"><i /> Système opérationnel</span>
          <button onClick={() => open(true)}>
            Ouvrir Luna <ArrowUpRight size={15} />
          </button>
        </div>

        <button
          className="luna-mobile-toggle"
          onClick={() => setMobileOpen((value) => !value)}
          aria-label="Ouvrir le menu"
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </nav>

      {mobileOpen ? (
        <div className="luna-mobile-menu">
          <a href="#fonctionnalites" onClick={() => setMobileOpen(false)}>Agent</a>
          <a href="#missions" onClick={() => setMobileOpen(false)}>Missions</a>
          <a href="#pipeline" onClick={() => setMobileOpen(false)}>Pipeline</a>
          <a href="#comment-ca-marche" onClick={() => setMobileOpen(false)}>Comment ça marche</a>
          <button onClick={() => open(true)}>Ouvrir Luna <ArrowUpRight size={15} /></button>
        </div>
      ) : null}
    </header>
  );
}

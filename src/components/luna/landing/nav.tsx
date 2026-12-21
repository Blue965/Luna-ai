import { ArrowUpRight } from "lucide-react";
import { LunaLogo } from "../logo";
import { useLunaStore } from "@/hooks/use-luna-store";

export function LandingNav() {
  const open = useLunaStore((s) => s.setAuthDialogOpen);
  return (
    <header className="launch-nav">
      <nav className="luna-width" aria-label="Navigation principale">
        <a href="#" aria-label="Accueil Luna AI">
          <LunaLogo className="text-xl" markClassName="size-9" />
        </a>
        <div className="launch-links">
          <a href="#fonctionnalites">Les outils</a>
          <a href="#comment-ca-marche">Comment ça marche</a>
        </div>
        <button className="nav-login" onClick={() => open(true)}>
          Connexion <ArrowUpRight size={15} />
        </button>
      </nav>
    </header>
  );
}

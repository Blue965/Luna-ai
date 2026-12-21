import { ArrowRight, ChevronDown } from "lucide-react";
import { useLunaStore } from "@/hooks/use-luna-store";
import { Island } from "./island";

export function Hero() {
  const open = useLunaStore((s) => s.setAuthDialogOpen);
  return (
    <section className="launch-hero luna-width">
      <div className="hero-copy">
        <h1>
          Ton prochain
          <br />
          monde <em>Roblox.</em>
        </h1>
        <p>
          Décris ton idée à Luna. Ton copilote IA prépare un plan, écrit le Luau
          et t’aide à donner vie à ton jeu dans Roblox Studio.
        </p>
        <div className="hero-actions">
          <button className="launch-button" onClick={() => open(true)}>
            Créer avec Luna <ArrowRight size={17} />
          </button>
          <a href="#fonctionnalites">
            Explorer les outils <ChevronDown size={15} />
          </a>
        </div>
      </div>
      <Island />
    </section>
  );
}

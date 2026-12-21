import { ArrowRight, Check, Gamepad2, Play } from "lucide-react";
import { useLunaStore } from "@/hooks/use-luna-store";
import { Island } from "./island";

export function Hero() {
  const open = useLunaStore((s) => s.setAuthDialogOpen);

  return (
    <section className="roblox-hero luna-width">
      <div className="roblox-hero-copy">
        <span className="roblox-kicker"><i /> Créateur IA pour Roblox Studio</span>
        <h1>
          Imagine un monde.
          <span>Luna le construit.</span>
        </h1>
        <p>
          Décris ton idée comme tu le ferais à un ami. Luna crée les scripts,
          construit le décor, ajoute les mécaniques et te prépare un vrai jeu Roblox.
        </p>

        <div className="roblox-hero-actions">
          <button className="roblox-play-button" onClick={() => open(true)}>
            <Play size={17} fill="currentColor" />
            Créer mon monde
            <ArrowRight size={17} />
          </button>
          <a href="#missions">
            <Gamepad2 size={17} />
            Voir les missions
          </a>
        </div>

        <div className="roblox-checks">
          <span><Check size={14} /> Plan avant chaque action</span>
          <span><Check size={14} /> Luau prêt pour Studio</span>
          <span><Check size={14} /> Export .rbxlx réel</span>
        </div>
      </div>

      <div className="roblox-hero-stage">
        <Island />
        <div className="roblox-quest-bubble">
          <span>MISSION ACTIVE</span>
          <strong>Construire le portail astral</strong>
          <div><i /><i /><i /><i /></div>
          <small>3 / 4 étapes terminées</small>
        </div>
      </div>
    </section>
  );
}

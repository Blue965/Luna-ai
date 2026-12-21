import { ArrowRight, Check, ChevronDown, Play } from "lucide-react";
import { useLunaStore } from "@/hooks/use-luna-store";
import { Island } from "./island";

export function Hero() {
  const open = useLunaStore((s) => s.setAuthDialogOpen);

  return (
    <section className="luna-hero luna-width">
      <div className="luna-hero-copy">
        <span className="luna-eyebrow"><i /> Luna Agent · Roblox Studio</span>
        <h1>
          De l’idée au
          <span>jeu jouable.</span>
        </h1>
        <p>
          Luna pense, construit et vérifie ton expérience Roblox. Scripts, interface,
          monde 3D, gameplay, VFX et export .rbxlx — dans un seul agent créatif.
        </p>

        <div className="luna-hero-actions">
          <button className="luna-primary-button" onClick={() => open(true)}>
            <Play size={16} fill="currentColor" />
            Commencer gratuitement
            <ArrowRight size={16} />
          </button>
          <a href="#fonctionnalites">
            Découvrir Luna <ChevronDown size={15} />
          </a>
        </div>

        <div className="luna-proof-row">
          <span><Check size={13} /> Aucun modèle à configurer</span>
          <span><Check size={13} /> Plan accepté avant action</span>
          <span><Check size={13} /> Export Roblox réel</span>
        </div>
      </div>

      <div className="luna-hero-stage">
        <Island />
        <div className="stage-float stage-float-one">
          <small>ÉTAPE 03</small>
          <strong>World build</strong>
          <span>300 objets · 12 scripts</span>
        </div>
        <div className="stage-float stage-float-two">
          <i />
          <span>Plan validé</span>
          <strong>Prêt pour Studio</strong>
        </div>
      </div>
    </section>
  );
}

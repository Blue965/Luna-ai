import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, Layers3, Play } from "lucide-react";
import { LunaLogo } from "../logo";
import { useLunaStore } from "@/hooks/use-luna-store";

export function HowItWorks() {
  const open = useLunaStore((s) => s.setAuthDialogOpen);

  return (
    <>
      <section id="pipeline" className="luna-pipeline luna-width">
        <div className="pipeline-copy">
          <span>Le pipeline Luna</span>
          <h2>Une mission claire.<br />Quatre résultats réels.</h2>
          <p>
            Luna garde le contexte, vérifie chaque étape et te montre exactement
            ce qu’elle crée dans Studio.
          </p>
          <button onClick={() => open(true)}>
            Lancer une mission <ArrowRight size={16} />
          </button>
        </div>

        <div className="pipeline-stack">
          {[
            ["01", "Comprendre", "Objectif, contraintes, style et architecture."],
            ["02", "Planifier", "Étapes concrètes, limites et vérifications."],
            ["03", "Construire", "Scripts, interface, monde et effets."],
            ["04", "Livrer", "Test, bilan et fichier Roblox prêt à ouvrir."],
          ].map(([number, title, text]) => (
            <div key={number}>
              <span>{number}</span>
              <div><strong>{title}</strong><p>{text}</p></div>
              <Check size={16} />
            </div>
          ))}
        </div>
      </section>

      <section id="comment-ca-marche" className="luna-final-cta luna-width">
        <div>
          <span>Prêt à construire ?</span>
          <h2>Ton prochain monde commence maintenant.</h2>
          <p>Décris une idée. Luna transforme l’intention en expérience Roblox.</p>
        </div>
        <button onClick={() => open(true)}>
          <Play size={16} fill="currentColor" />
          Créer avec Luna
          <ArrowRight size={16} />
        </button>
        <Layers3 className="cta-watermark" size={220} />
      </section>
    </>
  );
}

export function LandingFooter() {
  return (
    <footer className="luna-footer">
      <div className="luna-width">
        <LunaLogo />
        <p>Le copilote créatif pour Roblox Studio.</p>
        <nav>
          <Link to="/privacy">Confidentialité</Link>
          <Link to="/terms">Conditions</Link>
        </nav>
      </div>
    </footer>
  );
}

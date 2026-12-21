import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { LunaLogo } from "../logo";
import { useLunaStore } from "@/hooks/use-luna-store";

export function HowItWorks() {
  const open = useLunaStore((s) => s.setAuthDialogOpen);
  return (
    <section id="comment-ca-marche" className="launch-guide luna-width">
      <div>
        <h2>
          Ta première mission<span>.</span>
        </h2>
        <button className="launch-button" onClick={() => open(true)}>
          Ouvrir Luna <ArrowRight size={16} />
        </button>
      </div>
      <ol>
        {[
          [
            "Décris ton idée",
            "Indique ce que le joueur doit pouvoir faire, par exemple franchir un portail pour rejoindre une nouvelle zone.",
          ],
          [
            "Valide le plan",
            "Lis les étapes proposées par Luna et demande des ajustements avant de lancer la création.",
          ],
          [
            "Passe dans Studio",
            "Suis la mission, récupère les scripts ou l’export du jeu, puis teste ta création.",
          ],
        ].map(([title, detail], i) => (
          <li key={title}>
            <span>0{i + 1}</span>
            <div>
              <h3>{title}</h3>
              <p>{detail}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function LandingFooter() {
  return (
    <footer className="launch-footer">
      <div className="luna-width">
        <LunaLogo />
        <p>Luna AI est un outil indépendant pour Roblox Studio.</p>
        <Link to="/privacy">Confidentialité</Link>
        <Link to="/terms">Conditions</Link>
      </div>
    </footer>
  );
}

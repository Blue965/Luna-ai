import { Link } from "@tanstack/react-router";
import { ArrowRight, Gamepad2, Play } from "lucide-react";
import { LunaLogo } from "../logo";
import { useLunaStore } from "@/hooks/use-luna-store";

export function HowItWorks() {
  const open = useLunaStore((s) => s.setAuthDialogOpen);

  return (
    <>
      <section id="pipeline" className="roblox-pipeline luna-width">
        <div className="roblox-pipeline-copy">
          <span>Comment Luna construit</span>
          <h2>Une mission.<br />Quatre étapes.</h2>
          <p>Luna garde le contexte, te montre le plan et construit seulement après ton accord.</p>
          <button onClick={() => open(true)}>Commencer une mission <ArrowRight size={16} /></button>
        </div>
        <div className="roblox-pipeline-steps">
          {[
            ["01", "Tu décris", "Une idée, une mécanique ou un monde entier."],
            ["02", "Luna planifie", "Étapes, scripts, objets, effets et vérifications."],
            ["03", "Tu acceptes", "Tu gardes le contrôle avant toute modification."],
            ["04", "Tu joues", "Studio, playtest, export .rbxlx et bilan."],
          ].map(([n, title, text]) => (
            <div key={n}>
              <span>{n}</span>
              <div><strong>{title}</strong><p>{text}</p></div>
            </div>
          ))}
        </div>
      </section>

      <section className="roblox-final">
        <div className="roblox-final-inner luna-width">
          <div>
            <span>TON PROCHAIN MONDE ATTEND</span>
            <h2>Prêt à appuyer sur <em>Play ?</em></h2>
            <p>Raconte ton idée à Luna. Elle transforme la phrase en expérience Roblox.</p>
          </div>
          <button onClick={() => open(true)}>
            <Play size={18} fill="currentColor" />
            Jouer avec Luna
            <ArrowRight size={17} />
          </button>
          <Gamepad2 className="roblox-final-icon" size={260} />
        </div>
      </section>
    </>
  );
}

export function LandingFooter() {
  return (
    <footer className="roblox-footer">
      <div className="luna-width">
        <LunaLogo />
        <p>Luna AI — créé pour les développeurs Roblox.</p>
        <nav>
          <Link to="/privacy">Confidentialité</Link>
          <Link to="/terms">Conditions</Link>
        </nav>
      </div>
    </footer>
  );
}

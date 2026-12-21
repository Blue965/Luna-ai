import { ArrowRight, Box, Bug, Gamepad2, Sparkles } from "lucide-react";
import { useLunaStore } from "@/hooks/use-luna-store";

const MISSIONS = [
  { icon: Sparkles, color: "violet", type: "MONDE COMPLET", title: "Aventure astrale", text: "Construire un monde, une boucle de jeu, une interface et un export .rbxlx.", reward: "XP + 1 jeu" },
  { icon: Gamepad2, color: "cyan", type: "SYSTÈME", title: "Quêtes & sauvegarde", text: "Créer des quêtes, des récompenses et une sauvegarde DataStore.", reward: "XP + 12 scripts" },
  { icon: Box, color: "orange", type: "STUDIO", title: "Construire en direct", text: "Lire le lieu ouvert, ajouter les objets et vérifier dans Studio.", reward: "XP + 300 objets" },
  { icon: Bug, color: "green", type: "DÉBOGAGE", title: "Réparer une erreur", text: "Analyser l’Output, corriger le Luau et expliquer la cause.", reward: "XP + 1 correctif" },
];

export function MissionGallery() {
  const open = useLunaStore((s) => s.setAuthDialogOpen);

  return (
    <section id="missions" className="roblox-missions luna-width">
      <div className="roblox-section-heading">
        <span>Choisis ta mission</span>
        <h2>Chaque idée devient<br />une aventure jouable.</h2>
        <p>Commence avec une mission guidée, ou décris ton propre projet à Luna.</p>
      </div>

      <div className="roblox-mission-grid">
        {MISSIONS.map((mission) => (
          <button key={mission.title} type="button" onClick={() => open(true)} data-color={mission.color}>
            <div className="mission-card-top">
              <span><mission.icon size={18} /></span>
              <small>{mission.type}</small>
            </div>
            <h3>{mission.title}</h3>
            <p>{mission.text}</p>
            <div className="mission-reward">
              <span>RÉCOMPENSE</span>
              <strong>{mission.reward}</strong>
            </div>
            <span className="mission-play">Lancer <ArrowRight size={14} /></span>
          </button>
        ))}
      </div>
    </section>
  );
}

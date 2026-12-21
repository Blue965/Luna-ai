import { ArrowUpRight, Box, Bug, Gamepad2, Sparkles } from "lucide-react";
import { useLunaStore } from "@/hooks/use-luna-store";

const SHOWCASES = [
  {
    icon: Sparkles,
    tag: "Jeu complet",
    title: "Aventure astrale",
    text: "Un monde, une boucle de jeu, une interface et un export .rbxlx — à partir d’une seule phrase.",
    chips: ["GUI", "VFX", "SFX", ".rbxlx"],
  },
  {
    icon: Gamepad2,
    tag: "Systèmes",
    title: "Quêtes et sauvegarde",
    text: "Récompenses quotidiennes, streak et DataStore, avec un plan que tu acceptes avant l’écriture.",
    chips: ["DataStore", "Serveur", "Plan"],
  },
  {
    icon: Box,
    tag: "Studio",
    title: "Ton jeu, en direct",
    text: "Luna lit l’arborescence ouverte, lance un playtest et te dit ce que la console remonte.",
    chips: ["Plugin", "Playtest", "Undo"],
  },
  {
    icon: Bug,
    tag: "Vérification",
    title: "Erreurs expliquées",
    text: "Colle une stack Luau. Luna isole la cause, propose le correctif et vérifie que le plan tient.",
    chips: ["Luau", "Console", "Fix"],
  },
];

export function MissionGallery() {
  const open = useLunaStore((s) => s.setAuthDialogOpen);

  return (
    <section id="missions" className="luna-gallery luna-width">
      <div className="luna-section-heading">
        <span>Ce que Luna livre</span>
        <h2>Des missions, pas des brouillons.</h2>
        <p>
          Chaque demande devient un plan visible, des outils Studio et un résultat
          que tu peux ouvrir, tester ou exporter.
        </p>
      </div>
      <div className="luna-gallery-grid">
        {SHOWCASES.map((item) => (
          <button key={item.title} type="button" onClick={() => open(true)}>
            <div className="gallery-top">
              <item.icon size={16} />
              <span>{item.tag}</span>
              <ArrowUpRight size={15} />
            </div>
            <strong>{item.title}</strong>
            <p>{item.text}</p>
            <div className="gallery-chips">
              {item.chips.map((chip) => <span key={chip}>{chip}</span>)}
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}

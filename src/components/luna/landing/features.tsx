import { ArrowUpRight, Box, Braces, Sparkles, Workflow } from "lucide-react";

const CAPABILITIES = [
  {
    icon: Workflow,
    number: "01",
    title: "Planifie avant d’agir",
    text: "Luna décompose la demande, révèle les dépendances et attend ton accord avant toute modification.",
  },
  {
    icon: Braces,
    number: "02",
    title: "Écrit du Luau réel",
    text: "Architecture serveur/client, sécurité, DataStore, UI, états de jeu et gestion des erreurs.",
  },
  {
    icon: Box,
    number: "03",
    title: "Construit le monde",
    text: "Primitives, modèles, matériaux, rotations, VFX et composition 3D directement dans Studio.",
  },
  {
    icon: Sparkles,
    number: "04",
    title: "Livre une expérience",
    text: "Une boucle jouable, des scripts cohérents et un fichier .rbxlx prêt à ouvrir.",
  },
];

export function Features() {
  return (
    <section id="fonctionnalites" className="luna-capabilities luna-width">
      <div className="luna-section-heading">
        <span>Un agent, tout le pipeline</span>
        <h2>Tu décris. Luna construit.</h2>
        <p>
          Pas une simple fenêtre de chat. Une équipe créative spécialisée qui sait
          passer de la demande à un résultat Roblox vérifiable.
        </p>
      </div>

      <div className="luna-capability-grid">
        {CAPABILITIES.map((item) => (
          <article key={item.number}>
            <div className="capability-top">
              <span>{item.number}</span>
              <item.icon size={19} />
            </div>
            <h3>{item.title}</h3>
            <p>{item.text}</p>
            <ArrowUpRight size={17} />
          </article>
        ))}
      </div>
    </section>
  );
}

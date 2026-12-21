import { Box, Braces, Gamepad2, ShieldCheck } from "lucide-react";

const POWERS = [
  { icon: Gamepad2, level: "NIVEAU 01", title: "Pense le jeu", text: "Boucle de gameplay, progression, récompenses et objectifs bien définis." },
  { icon: Braces, level: "NIVEAU 02", title: "Écrit le Luau", text: "Serveur, client, UI, DataStore, sécurité et erreurs gérées." },
  { icon: Box, level: "NIVEAU 03", title: "Construit le monde", text: "Décor, chemins, plateformes, modèles, matériaux et effets." },
  { icon: ShieldCheck, level: "NIVEAU 04", title: "Teste avant de livrer", text: "Plan accepté, vérifications, playtest et bilan honnête." },
];

export function Features() {
  return (
    <section id="fonctionnalites" className="roblox-powers luna-width">
      <div className="roblox-section-heading">
        <span>Les pouvoirs de Luna</span>
        <h2>Une vraie équipe créative,<br />dans une seule IA.</h2>
        <p>
          Luna ne donne pas juste du code. Elle relie les idées, les systèmes,
          le monde et les tests pour construire une expérience cohérente.
        </p>
      </div>

      <div className="roblox-power-grid">
        {POWERS.map((power) => (
          <article key={power.level}>
            <div className="power-icon"><power.icon size={22} /></div>
            <span>{power.level}</span>
            <h3>{power.title}</h3>
            <p>{power.text}</p>
            <i />
          </article>
        ))}
      </div>
    </section>
  );
}

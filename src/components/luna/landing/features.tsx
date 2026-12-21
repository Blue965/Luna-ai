import { useState } from "react";
import { ArrowUpRight, Code2, Bug, Gamepad2 } from "lucide-react";

const tools = [
  {
    name: "Atelier Luau",
    icon: Code2,
    summary: "Du brief au script.",
    detail:
      "Décris une mécanique pour obtenir son script, son emplacement dans Studio et une explication du code.",
    sample: "« Crée un checkpoint qui sauvegarde la progression. »",
  },
  {
    name: "Clinique du code",
    icon: Bug,
    summary: "De l’erreur au correctif.",
    detail:
      "Colle ton script et le message de l’Output. Luna identifie la cause probable et te propose une correction ciblée.",
    sample: "« Pourquoi mon checkpoint se déclenche deux fois ? »",
  },
  {
    name: "Architecte gameplay",
    icon: Gamepad2,
    summary: "De la règle au jeu.",
    detail:
      "Règle les courbes de progression, le prix des objets et les récompenses pour construire ton économie.",
    sample: "« Équilibre les récompenses des dix premiers niveaux. »",
  },
];

export function Features() {
  const [selected, setSelected] = useState<number | null>(null);
  return (
    <section id="fonctionnalites" className="launch-tools luna-width">
      <h2>
        Ta boîte à outils<span>.</span>
      </h2>
      <div className="tool-grid">
        {tools.map((tool, i) => (
          <article key={tool.name} className="launch-tool" data-tone={i}>
            <button
              aria-expanded={selected === i}
              aria-controls={`tool-panel-${i}`}
              onClick={() => setSelected(selected === i ? null : i)}
            >
              <span className="tool-symbol">
                <tool.icon size={22} />
              </span>
              <ArrowUpRight className="tool-arrow" size={18} />
              <strong>{tool.name}</strong>
              <span>{tool.summary}</span>
            </button>
            <div
              hidden={selected !== i}
              id={`tool-panel-${i}`}
              className="tool-detail"
            >
              <p>{tool.detail}</p>
              <p>{tool.sample}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

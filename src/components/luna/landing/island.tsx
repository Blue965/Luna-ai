import { Box, Code2, Gamepad2, Sparkles } from "lucide-react";

export function Island() {
  return (
    <figure className="roblox-world" aria-label="Monde Roblox construit par Luna">
      <div className="roblox-world-toolbar">
        <span><i /> Luna Studio</span>
        <span>Mission · Monde astral</span>
      </div>

      <div className="roblox-sky">
        <span className="sky-sun" />
        <span className="sky-cloud sky-cloud-one" />
        <span className="sky-cloud sky-cloud-two" />
        <span className="sky-star sky-star-one">✦</span>
        <span className="sky-star sky-star-two">✦</span>
      </div>

      <div className="roblox-island">
        <div className="block-terrain terrain-back" />
        <div className="block-terrain terrain-main" />
        <div className="block-terrain terrain-front" />

        <div className="block-path path-one" />
        <div className="block-path path-two" />
        <div className="block-path path-three" />

        <div className="roblox-portal">
          <span className="portal-ring portal-ring-one" />
          <span className="portal-ring portal-ring-two" />
          <span className="portal-core"><Sparkles size={22} /></span>
        </div>

        <div className="roblox-tree tree-one"><i /><b /></div>
        <div className="roblox-tree tree-two"><i /><b /></div>
        <div className="roblox-tree tree-three"><i /><b /></div>

        <div className="roblox-character">
          <span className="character-head" />
          <span className="character-body" />
          <span className="character-arm character-arm-left" />
          <span className="character-arm character-arm-right" />
          <span className="character-leg character-leg-left" />
          <span className="character-leg character-leg-right" />
        </div>

        <div className="world-object object-crystal"><i /><b /></div>
        <div className="world-object object-chest"><i /><b /></div>
      </div>

      <div className="roblox-hud">
        <div><Gamepad2 size={15} /><span><b>Jeu jouable</b> Boucle active</span></div>
        <div><Code2 size={15} /><span><b>12 scripts</b> Serveur + client</span></div>
        <div><Box size={15} /><span><b>300 objets</b> Monde construit</span></div>
      </div>

      <figcaption>
        <span>MONDE LUNA · ZONE 01</span>
        <strong>Portail astral</strong>
      </figcaption>
    </figure>
  );
}

import { Box, Code2, Sparkles, Zap } from "lucide-react";

export function Island() {
  return (
    <figure className="luna-world-stage" aria-label="Interface Luna Agent pour Roblox Studio">
      <div className="world-stage-top">
        <span><Box size={14} /> Luna World Engine</span>
        <span className="world-stage-live"><i /> Live build</span>
      </div>

      <div className="world-stage-viewport">
        <div className="world-grid" />
        <div className="world-orbit world-orbit-one" />
        <div className="world-orbit world-orbit-two" />
        <div className="world-core">
          <span className="world-core-glow" />
          <Sparkles size={30} />
        </div>
        <div className="world-chip world-chip-code">
          <Code2 size={14} />
          <span><b>Luau</b> 12 scripts</span>
        </div>
        <div className="world-chip world-chip-vfx">
          <Zap size={14} />
          <span><b>VFX</b> 8 effets</span>
        </div>
        <div className="world-chip world-chip-world">
          <Box size={14} />
          <span><b>World</b> 300 objets</span>
        </div>
      </div>

      <figcaption className="world-stage-bottom">
        <div>
          <small>MISSION EN COURS</small>
          <strong>Portail astral · zone 01</strong>
        </div>
        <span>94%</span>
      </figcaption>
    </figure>
  );
}

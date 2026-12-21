/**
 * Illustrations vectorielles des Créations Luna :
 *  - miniatures de jeux Roblox (format 16:9),
 *  - items UGC stylisés (format carré).
 * Purement décoratives, elles ne chargent aucun asset externe.
 */
import { useId } from "react";
import { cn } from "@/lib/utils";

export type ThumbVariant = "lava" | "pets" | "tycoon";
export type UgcVariant = "wings" | "hoodie" | "halo" | "dragon";

const THUMB_LABELS: Record<ThumbVariant, string> = {
  lava: "Miniature de jeu : Lava Leap, un obby au-dessus d’un volcan",
  pets: "Miniature de jeu : Pet Haven, un simulateur de créatures",
  tycoon: "Miniature de jeu : Neon Tycoon, un tycoon cyberpunk",
};

const UGC_LABELS: Record<UgcVariant, string> = {
  wings: "Item UGC : ailes en cristal",
  hoodie: "Item UGC : hoodie cyberpunk",
  halo: "Item UGC : couronne de cristal",
  dragon: "Item UGC : bébé dragon",
};

export function ThumbArt({
  variant,
  className,
}: {
  variant: ThumbVariant;
  className?: string;
}) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <svg
      viewBox="0 0 640 360"
      preserveAspectRatio="xMidYMid slice"
      className={cn("h-full w-full", className)}
      role="img"
      aria-label={THUMB_LABELS[variant]}
    >
      {variant === "lava" && <LavaScene p={id} />}
      {variant === "pets" && <PetsScene p={id} />}
      {variant === "tycoon" && <TycoonScene p={id} />}
    </svg>
  );
}

function LavaScene({ p }: { p: string }) {
  const slab = (x: number, y: number, s = 1) => (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <polygon points="0,-14 86,-38 128,-16 42,8" fill="#474761" />
      <polygon points="42,8 128,-16 128,14 42,38" fill="#2b2b42" />
      <polygon points="0,-14 42,8 42,38 0,16" fill="#1d1d30" />
      <polyline points="42,38 128,14" stroke="#ff8a3d" strokeWidth="2.5" opacity="0.85" />
    </g>
  );
  return (
    <>
      <defs>
        <linearGradient id={`${p}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#120816" />
          <stop offset="0.55" stopColor="#2b1021" />
          <stop offset="1" stopColor="#5c1f14" />
        </linearGradient>
        <radialGradient id={`${p}-lava`} cx="0.5" cy="1" r="0.85">
          <stop offset="0" stopColor="#ffd166" />
          <stop offset="0.4" stopColor="#ff6b1a" />
          <stop offset="1" stopColor="#ff6b1a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${p}-title`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#ffc38b" />
        </linearGradient>
      </defs>
      <rect width="640" height="360" fill={`url(#${p}-sky)`} />
      {[
        [70, 40],
        [180, 26],
        [300, 52],
        [420, 30],
        [540, 48],
        [600, 22],
        [250, 78],
        [480, 70],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" fill="#ffd9b3" opacity="0.7" />
      ))}
      <polygon points="-20,320 130,138 270,320" fill="#231327" />
      <polygon points="80,180 130,138 150,164 128,158 104,180" fill="#3a1e33" />
      <polygon points="330,320 470,168 640,320" fill="#1d1024" />
      <polygon points="430,212 470,168 492,198 466,188 448,212" fill="#33192f" />
      <ellipse cx="320" cy="360" rx="420" ry="150" fill={`url(#${p}-lava)`} />
      <ellipse cx="320" cy="378" rx="330" ry="66" fill="#ff7a1a" opacity="0.55" />
      <ellipse cx="320" cy="372" rx="230" ry="36" fill="#ffd166" opacity="0.55" />
      {slab(58, 268, 0.95)}
      {slab(190, 200, 0.8)}
      {slab(452, 176, 0.92)}
      {slab(536, 292, 1)}
      {/* Avatar en plein saut */}
      <g transform="translate(318 148) rotate(-14)">
        <rect x="-19" y="-46" width="38" height="34" rx="9" fill="#f6c56f" />
        <path d="M-19 -38 Q0 -56 19 -38 L19 -44 Q0 -62 -19 -44 Z" fill="#7c3aed" />
        <rect x="-23" y="-14" width="46" height="46" rx="8" fill="#22d3ee" />
        <path d="M-8 -12 L0 6 L8 -12" fill="none" stroke="#a5f3fc" strokeWidth="3" strokeLinecap="round" />
        <rect x="-38" y="-12" width="13" height="38" rx="6" fill="#f6c56f" transform="rotate(24 -32 7)" />
        <rect x="25" y="-12" width="13" height="38" rx="6" fill="#f6c56f" transform="rotate(-28 32 7)" />
        <rect x="-20" y="30" width="16" height="38" rx="6" fill="#1e293b" />
        <rect x="4" y="30" width="16" height="38" rx="6" fill="#1e293b" transform="rotate(18 12 49)" />
        <circle cx="-7" cy="-32" r="3" fill="#1e293b" />
        <circle cx="7" cy="-32" r="3" fill="#1e293b" />
        <path d="M-6 -24 Q0 -19 6 -24" fill="none" stroke="#1e293b" strokeWidth="2.4" strokeLinecap="round" />
      </g>
      <g fill="#ffd166">
        <circle cx="246" cy="112" r="7" />
        <circle cx="406" cy="118" r="6" />
        <circle cx="532" cy="96" r="5" />
        <circle cx="150" cy="118" r="5" />
      </g>
      <text x="34" y="62" fontFamily="Geist, Segoe UI, sans-serif" fontSize="12.5" fontWeight="700" letterSpacing="2" fill="#ffe1bf">
        OBBY · 30s
      </text>
      <text
        x="32"
        y="332"
        fontFamily="Geist, Segoe UI, sans-serif"
        fontSize="56"
        fontWeight="800"
        letterSpacing="-2"
        fill={`url(#${p}-title)`}
        style={{ filter: "drop-shadow(0 6px 16px rgba(0,0,0,0.65))" }}
      >
        LAVA LEAP
      </text>
    </>
  );
}

function PetsScene({ p }: { p: string }) {
  const blob = (
    x: number,
    y: number,
    s: number,
    c1: string,
    c2: string,
    rotate = 0,
  ) => (
    <g transform={`translate(${x} ${y}) rotate(${rotate}) scale(${s})`}>
      <ellipse cx="0" cy="34" rx="38" ry="10" fill="#000" opacity="0.25" />
      <path d="M-34 -14 L-46 -42 L-20 -34 Z" fill={c1} />
      <path d="M34 -14 L46 -42 L20 -34 Z" fill={c1} />
      <circle cx="0" cy="0" r="38" fill={c2} />
      <circle cx="-13" cy="-4" r="7" fill="#fff" />
      <circle cx="13" cy="-4" r="7" fill="#fff" />
      <circle cx="-12" cy="-3" r="3.6" fill="#1e1b4b" />
      <circle cx="14" cy="-3" r="3.6" fill="#1e1b4b" />
      <circle cx="-10.5" cy="-4.6" r="1.3" fill="#fff" />
      <circle cx="15.5" cy="-4.6" r="1.3" fill="#fff" />
      <path d="M-7 12 Q0 18 7 12" fill="none" stroke="#1e1b4b" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="-24" cy="8" r="5" fill="#fff" opacity="0.35" />
      <circle cx="24" cy="8" r="5" fill="#fff" opacity="0.35" />
    </g>
  );
  return (
    <>
      <defs>
        <linearGradient id={`${p}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1b1035" />
          <stop offset="0.55" stopColor="#3b1d6e" />
          <stop offset="1" stopColor="#7c3aed" />
        </linearGradient>
        <linearGradient id={`${p}-egg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fef3c7" />
          <stop offset="0.45" stopColor="#f0abfc" />
          <stop offset="1" stopColor="#7c3aed" />
        </linearGradient>
        <radialGradient id={`${p}-glow`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fef08a" stopOpacity="0.85" />
          <stop offset="1" stopColor="#fef08a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${p}-title`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#fbcfe8" />
        </linearGradient>
      </defs>
      <rect width="640" height="360" fill={`url(#${p}-sky)`} />
      {[
        [80, 50],
        [170, 90],
        [520, 44],
        [590, 96],
        [420, 60],
        [110, 140],
        [560, 160],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="2" fill="#fde68a" opacity="0.8" />
      ))}
      <circle cx="320" cy="176" r="190" fill={`url(#${p}-glow)`} opacity="0.55" />
      {/* Île */}
      <ellipse cx="320" cy="352" rx="330" ry="72" fill="#2e1065" />
      <ellipse cx="320" cy="336" rx="280" ry="48" fill="#4c1d95" />
      <ellipse cx="320" cy="326" rx="250" ry="36" fill="#16a34a" />
      <ellipse cx="320" cy="320" rx="230" ry="26" fill="#22c55e" />
      {/* Rayons */}
      {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
        <polygon
          key={deg}
          points="320,190 300,60 340,60"
          fill="#fde68a"
          opacity="0.08"
          transform={`rotate(${deg} 320 190)`}
        />
      ))}
      {/* Œuf magique */}
      <ellipse cx="320" cy="286" rx="86" ry="18" fill="#000" opacity="0.3" />
      <path
        d="M320 104 C 380 104 402 176 402 222 C 402 268 366 294 320 294 C 274 294 238 268 238 222 C 238 176 260 104 320 104 Z"
        fill={`url(#${p}-egg)`}
        stroke="#fff"
        strokeOpacity="0.55"
        strokeWidth="2"
      />
      <path
        d="M262 210 L286 190 L302 214 L324 188 L342 216 L364 192 L384 212"
        fill="none"
        stroke="#fef08a"
        strokeWidth="6"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <path
        d="M262 210 L286 190 L302 214 L324 188 L342 216 L364 192 L384 212 L384 200 L342 204 L324 176 L302 202 L286 178 Z"
        fill="#fef9c3"
        opacity="0.5"
      />
      <ellipse cx="287" cy="170" rx="14" ry="24" fill="#fff" opacity="0.35" transform="rotate(-24 287 170)" />
      {/* Petits compagnons */}
      {blob(128, 270, 0.95, "#f472b6", "#fb7185", -8)}
      {blob(516, 262, 1, "#22d3ee", "#38bdf8", 9)}
      {blob(438, 314, 0.7, "#fbbf24", "#facc15", 4)}
      {blob(196, 322, 0.62, "#a78bfa", "#c084fc", -5)}
      <g fill="#fde68a">
        <path d="M96 80 l4 10 10 4 -10 4 -4 10 -4 -10 -10 -4 10 -4z" />
        <path d="M530 120 l3.5 9 9 3.5 -9 3.5 -3.5 9 -3.5 -9 -9 -3.5 9 -3.5z" />
        <path d="M470 70 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z" />
      </g>
      <text x="34" y="62" fontFamily="Geist, Segoe UI, sans-serif" fontSize="12.5" fontWeight="700" letterSpacing="2" fill="#fbcfe8">
        SIMULATOR · ÉVÉNEMENT
      </text>
      <text
        x="32"
        y="332"
        fontFamily="Geist, Segoe UI, sans-serif"
        fontSize="56"
        fontWeight="800"
        letterSpacing="-2"
        fill={`url(#${p}-title)`}
        style={{ filter: "drop-shadow(0 6px 16px rgba(0,0,0,0.55))" }}
      >
        PET HAVEN
      </text>
    </>
  );
}

function TycoonScene({ p }: { p: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`${p}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#070b1e" />
          <stop offset="0.6" stopColor="#141238" />
          <stop offset="1" stopColor="#2b1a5e" />
        </linearGradient>
        <linearGradient id={`${p}-floor`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1b1140" />
          <stop offset="1" stopColor="#070b1e" />
        </linearGradient>
        <linearGradient id={`${p}-b1`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2b2b55" />
          <stop offset="1" stopColor="#15153a" />
        </linearGradient>
        <linearGradient id={`${p}-title`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#67e8f9" />
        </linearGradient>
      </defs>
      <rect width="640" height="360" fill={`url(#${p}-sky)`} />
      <circle cx="520" cy="76" r="34" fill="#c4b5fd" opacity="0.85" />
      <circle cx="520" cy="76" r="52" fill="#a78bfa" opacity="0.16" />
      {/* Skyline */}
      {[
        [40, 170, 46, 110],
        [96, 200, 34, 80],
        [440, 190, 40, 100],
        [490, 160, 54, 130],
        [556, 210, 44, 80],
      ].map(([x, y, w, h]) => (
        <g key={`${x}-${y}`}>
          <rect x={x} y={y} width={w} height={h} fill="#17153d" />
          {Array.from({ length: Math.floor(h / 22) }).map((_, r) => (
            <rect
              key={r}
              x={x + 8}
              y={y + 12 + r * 22}
              width={w - 16}
              height="6"
              rx="1"
              fill={r % 2 ? "#22d3ee" : "#f472b6"}
              opacity="0.75"
            />
          ))}
        </g>
      ))}
      {/* Sol isométrique */}
      <polygon points="0,270 640,240 640,360 0,360" fill={`url(#${p}-floor)`} />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <line
          key={i}
          x1={80 + i * 110}
          y1={262}
          x2={-140 + i * 230}
          y2={380}
          stroke="#8b5cf6"
          strokeOpacity="0.28"
          strokeWidth="1.2"
        />
      ))}
      <line x1="0" y1="300" x2="640" y2="278" stroke="#22d3ee" strokeOpacity="0.25" strokeWidth="1.2" />
      {/* Bâtiments néon */}
      <g>
        <polygon points="180,250 262,226 344,250 344,332 262,356 180,332" fill="#12102b" />
        <polygon points="180,250 262,226 344,250 262,274" fill="#262357" />
        <polygon points="180,250 262,274 262,356 180,332" fill={`url(#${p}-b1)`} />
        <polygon points="262,274 344,250 344,332 262,356" fill="#0e0c22" />
        {[0, 1, 2].map((r) =>
          [0, 1].map((c) => (
            <rect
              key={`${r}-${c}`}
              x={196 + c * 30}
              y={284 + r * 20}
              width="18"
              height="10"
              rx="2"
              fill={r === 1 && c === 1 ? "#f472b6" : "#22d3ee"}
              opacity={r === 1 && c === 1 ? 0.95 : 0.8}
            />
          )),
        )}
        <polyline points="262,274 262,356" stroke="#22d3ee" strokeWidth="2" opacity="0.6" />
        <rect x="254" y="216" width="16" height="12" rx="2" fill="#a78bfa" />
        <circle cx="262" cy="216" r="12" fill="#fde68a" opacity="0.28" />
      </g>
      <g>
        <polygon points="356,266 420,244 486,266 486,322 420,344 356,322" fill="#151233" />
        <polygon points="356,266 420,244 486,266 420,288" fill="#2f2a6b" />
        <polygon points="356,266 420,288 420,344 356,322" fill="#211d4a" />
        <polygon points="420,288 486,266 486,322 420,344" fill="#12102b" />
        <rect x="372" y="296" width="16" height="9" rx="2" fill="#22d3ee" />
        <rect x="440" y="300" width="16" height="9" rx="2" fill="#f472b6" />
      </g>
      {/* Pièces et éclats */}
      <g>
        <circle cx="318" cy="118" r="17" fill="#fbbf24" />
        <circle cx="318" cy="118" r="12" fill="#fde68a" />
        <text x="318" y="123" textAnchor="middle" fontFamily="Geist, Segoe UI, sans-serif" fontSize="15" fontWeight="800" fill="#b45309">
          R$
        </text>
        <circle cx="372" cy="92" r="12" fill="#fbbf24" />
        <circle cx="372" cy="92" r="8" fill="#fde68a" />
        <circle cx="268" cy="164" r="12" fill="#fbbf24" />
        <circle cx="268" cy="164" r="8" fill="#fde68a" />
      </g>
      <g fill="#67e8f9">
        <path d="M120 100 l3.5 9 9 3.5 -9 3.5 -3.5 9 -3.5 -9 -9 -3.5 9 -3.5z" opacity="0.85" />
        <path d="M420 110 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z" opacity="0.7" />
      </g>
      <text x="34" y="62" fontFamily="Geist, Segoe UI, sans-serif" fontSize="12.5" fontWeight="700" letterSpacing="2" fill="#a5f3fc">
        TYCOON · UPDATE 2
      </text>
      <text
        x="32"
        y="332"
        fontFamily="Geist, Segoe UI, sans-serif"
        fontSize="52"
        fontWeight="800"
        letterSpacing="-2"
        fill={`url(#${p}-title)`}
        style={{ filter: "drop-shadow(0 6px 16px rgba(0,0,0,0.65))" }}
      >
        NEON TYCOON
      </text>
    </>
  );
}

export function UgcArt({
  variant,
  className,
}: {
  variant: UgcVariant;
  className?: string;
}) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <svg
      viewBox="0 0 400 400"
      preserveAspectRatio="xMidYMid slice"
      className={cn("h-full w-full", className)}
      role="img"
      aria-label={UGC_LABELS[variant]}
    >
      <defs>
        <radialGradient id={`${id}-glow`} cx="0.5" cy="0.46" r="0.52">
          <stop offset="0" stopColor="#8b5cf6" stopOpacity="0.55" />
          <stop offset="0.6" stopColor="#22d3ee" stopOpacity="0.14" />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-floor`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#a78bfa" stopOpacity="0.45" />
          <stop offset="1" stopColor="#a78bfa" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="400" height="400" fill="#0a0a12" />
      <rect width="400" height="400" fill={`url(#${id}-glow)`} />
      <ellipse cx="200" cy="336" rx="128" ry="26" fill={`url(#${id}-floor)`} />
      <ellipse cx="200" cy="338" rx="74" ry="12" fill="#000" opacity="0.5" />
      {/* trame de sol */}
      {[0, 1, 2, 3].map((i) => (
        <ellipse
          key={i}
          cx="200"
          cy="338"
          rx={92 + i * 34}
          ry={16 + i * 9}
          fill="none"
          stroke="#8b5cf6"
          strokeOpacity={0.18 - i * 0.035}
          strokeWidth="1"
        />
      ))}
      {Array.from({ length: 18 }).map((_, i) => {
        const angle = (i / 18) * Math.PI * 2;
        return (
          <line
            key={i}
            x1={200 + Math.cos(angle) * 92}
            y1={338 + Math.sin(angle) * 16}
            x2={200 + Math.cos(angle) * 200}
            y2={338 + Math.sin(angle) * 44}
            stroke="#8b5cf6"
            strokeOpacity="0.12"
            strokeWidth="1"
          />
        );
      })}
      {variant === "wings" && <WingsArt id={id} />}
      {variant === "hoodie" && <HoodieArt id={id} />}
      {variant === "halo" && <HaloArt id={id} />}
      {variant === "dragon" && <DragonArt id={id} />}
    </svg>
  );
}

function Sparkles({ color = "#e9d5ff" }: { color?: string }) {
  return (
    <g fill={color}>
      <path d="M82 104 l4 11 11 4 -11 4 -4 11 -4 -11 -11 -4 11 -4z" opacity="0.9" />
      <path d="M316 86 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3z" opacity="0.8" />
      <path d="M302 286 l2.6 7 7 2.6 -7 2.6 -2.6 7 -2.6 -7 -7 -2.6 7 -2.6z" opacity="0.65" />
      <circle cx="112" cy="272" r="2.6" opacity="0.6" />
      <circle cx="330" cy="188" r="2.2" opacity="0.55" />
    </g>
  );
}

function WingsArt({ id }: { id: string }) {
  const wing = (
    <>
      <path
        d="M200 214 C 172 146 112 96 46 96 C 66 124 64 146 84 160 C 64 178 76 210 108 216 C 126 250 168 246 198 224 Z"
        fill={`url(#${id}-wing)`}
        stroke="rgba(255,255,255,0.55)"
        strokeWidth="2.4"
      />
      <path d="M182 196 C 148 150 106 122 70 110" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="2" />
      <path d="M174 206 C 140 176 116 164 96 164" fill="none" stroke="rgba(255,255,255,0.38)" strokeWidth="1.6" />
      <path d="M164 220 C 146 208 130 202 116 202" fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="1.4" />
    </>
  );
  return (
    <>
      <defs>
        <linearGradient id={`${id}-wing`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#67e8f9" />
          <stop offset="0.5" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#f0abfc" />
        </linearGradient>
      </defs>
      <g style={{ filter: "drop-shadow(0 0 22px rgba(139,92,246,0.65))" }}>
        {wing}
        <g transform="translate(400 0) scale(-1 1)">{wing}</g>
      </g>
      <g transform="translate(200 208)">
        <polygon points="0,-42 20,-6 0,44 -20,-6" fill="#f5f3ff" />
        <polygon points="0,-42 20,-6 0,2" fill="#c4b5fd" />
        <polygon points="0,44 20,-6 0,2" fill="#a78bfa" />
        <circle cx="0" cy="-2" r="34" fill="#a78bfa" opacity="0.22" />
      </g>
      <Sparkles />
    </>
  );
}

function HoodieArt({ id }: { id: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`${id}-cloth`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2b2b40" />
          <stop offset="1" stopColor="#14141f" />
        </linearGradient>
        <linearGradient id={`${id}-neon`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a78bfa" />
          <stop offset="1" stopColor="#22d3ee" />
        </linearGradient>
      </defs>
      <g style={{ filter: "drop-shadow(0 0 20px rgba(139,92,246,0.45))" }}>
        {/* manches */}
        <path d="M148 128 L104 162 L122 210 L152 192 Z" fill={`url(#${id}-cloth)`} stroke="rgba(255,255,255,0.09)" strokeWidth="1.5" />
        <path d="M252 128 L296 162 L278 210 L248 192 Z" fill={`url(#${id}-cloth)`} stroke="rgba(255,255,255,0.09)" strokeWidth="1.5" />
        <path d="M110 170 L128 158" stroke={`url(#${id}-neon)`} strokeWidth="4" strokeLinecap="round" />
        <path d="M290 170 L272 158" stroke={`url(#${id}-neon)`} strokeWidth="4" strokeLinecap="round" />
        {/* corps */}
        <path
          d="M152 122 Q 200 140 248 122 L 264 148 L 258 304 Q 200 320 142 304 L 136 148 Z"
          fill={`url(#${id}-cloth)`}
          stroke="rgba(255,255,255,0.1)"
          strokeWidth="1.5"
        />
        {/* poche kangourou */}
        <path d="M166 252 Q 200 262 234 252 L 228 292 Q 200 300 172 292 Z" fill="#1c1c2b" stroke="rgba(255,255,255,0.08)" strokeWidth="1.2" />
        {/* capuche */}
        <path d="M164 122 Q 200 84 236 122 Q 222 148 200 150 Q 178 148 164 122 Z" fill="#1a1a28" stroke={`url(#${id}-neon)`} strokeWidth="2.4" />
        <path d="M186 144 L188 178" stroke="#c4b5fd" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M214 144 L212 178" stroke="#c4b5fd" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="188" cy="182" r="3.4" fill="#a78bfa" />
        <circle cx="212" cy="182" r="3.4" fill="#a78bfa" />
        {/* bandes lumineuses */}
        <path d="M142 300 Q 200 316 258 300" fill="none" stroke={`url(#${id}-neon)`} strokeWidth="3.4" strokeLinecap="round" />
        <path d="M200 214 L212 232 L200 250 L188 232 Z" fill="#67e8f9" opacity="0.9" />
        <path d="M200 206 L208 217 L200 226 L192 217 Z" fill="#e9d5ff" />
      </g>
      <Sparkles />
    </>
  );
}

function HaloArt({ id }: { id: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`${id}-gold`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fef08a" />
          <stop offset="0.45" stopColor="#fbbf24" />
          <stop offset="1" stopColor="#a78bfa" />
        </linearGradient>
        <linearGradient id={`${id}-gem`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#e0f2fe" />
          <stop offset="0.5" stopColor="#67e8f9" />
          <stop offset="1" stopColor="#8b5cf6" />
        </linearGradient>
      </defs>
      <g style={{ filter: "drop-shadow(0 0 22px rgba(251,191,36,0.4))" }}>
        <ellipse cx="200" cy="284" rx="102" ry="30" fill="none" stroke={`url(#${id}-gold)`} strokeWidth="17" transform="rotate(-8 200 284)" />
        <ellipse cx="200" cy="284" rx="102" ry="30" fill="none" stroke="#fff7d6" strokeOpacity="0.5" strokeWidth="2.5" transform="rotate(-8 200 284)" />
        {[
          [128, 268, 30],
          [166, 252, 46],
          [200, 246, 64],
          [234, 252, 46],
          [272, 268, 30],
        ].map(([x, y, h], i) => (
          <g key={i} transform={`translate(${x} ${y})`}>
            <polygon points={`0,${-h} 15,-14 0,8 -15,-14`} fill={`url(#${id}-gem)`} stroke="rgba(255,255,255,0.65)" strokeWidth="1.6" />
            <polygon points={`0,${-h} 15,-14 0,-4`} fill="#fff" opacity="0.28" />
          </g>
        ))}
        <g transform="translate(200 292)">
          <polygon points="0,-18 13,0 0,18 -13,0" fill="#fef9c3" />
          <polygon points="0,-18 13,0 0,0" fill="#fde68a" />
        </g>
        <ellipse cx="200" cy="290" rx="122" ry="40" fill="none" stroke="#fbbf24" strokeOpacity="0.16" strokeWidth="10" transform="rotate(-8 200 290)" />
      </g>
      <Sparkles color="#fef3c7" />
    </>
  );
}

function DragonArt({ id }: { id: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`${id}-body`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a78bfa" />
          <stop offset="0.55" stopColor="#7c3aed" />
          <stop offset="1" stopColor="#2563eb" />
        </linearGradient>
        <linearGradient id={`${id}-belly`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e0f2fe" />
          <stop offset="1" stopColor="#93c5fd" />
        </linearGradient>
      </defs>
      <g style={{ filter: "drop-shadow(0 0 22px rgba(124,58,237,0.55))" }}>
        {/* queue */}
        <path d="M264 262 C 318 268 336 222 320 196" fill="none" stroke="#6d28d9" strokeWidth="20" strokeLinecap="round" />
        <path d="M320 196 l-16 4 10 -20 z" fill="#67e8f9" />
        {/* ailes */}
        <path d="M138 232 C 102 196 84 158 100 138 C 122 150 142 168 154 192 Z" fill="#22d3ee" opacity="0.8" />
        <path d="M262 232 C 298 196 316 158 300 138 C 278 150 258 168 246 192 Z" fill="#22d3ee" opacity="0.8" />
        {/* corps */}
        <ellipse cx="200" cy="248" rx="78" ry="64" fill={`url(#${id}-body)`} />
        <ellipse cx="200" cy="262" rx="48" ry="42" fill={`url(#${id}-belly)`} opacity="0.92" />
        {/* pattes */}
        <ellipse cx="156" cy="300" rx="22" ry="14" fill="#5b21b6" />
        <ellipse cx="244" cy="300" rx="22" ry="14" fill="#5b21b6" />
        {/* cornes */}
        <path d="M158 130 L146 84 L182 112 Z" fill="#fde68a" />
        <path d="M242 130 L254 84 L218 112 Z" fill="#fde68a" />
        {/* tête */}
        <circle cx="200" cy="168" r="62" fill={`url(#${id}-body)`} />
        <ellipse cx="200" cy="190" rx="40" ry="28" fill={`url(#${id}-belly)`} />
        {/* yeux */}
        <ellipse cx="176" cy="158" rx="14" ry="16" fill="#fff" />
        <ellipse cx="224" cy="158" rx="14" ry="16" fill="#fff" />
        <circle cx="179" cy="160" r="8" fill="#1e1b4b" />
        <circle cx="221" cy="160" r="8" fill="#1e1b4b" />
        <circle cx="182" cy="156" r="3" fill="#fff" />
        <circle cx="224" cy="156" r="3" fill="#fff" />
        {/* narines + sourire */}
        <circle cx="190" cy="184" r="2.6" fill="#1e3a8a" />
        <circle cx="210" cy="184" r="2.6" fill="#1e3a8a" />
        <path d="M184 198 Q 200 210 216 198" fill="none" stroke="#1e3a8a" strokeWidth="3" strokeLinecap="round" />
        <path d="M192 198 l4 6 -4 1z" fill="#fff" />
        <path d="M208 198 l-4 6 4 1z" fill="#fff" />
        {/* joues */}
        <circle cx="152" cy="186" r="9" fill="#f472b6" opacity="0.5" />
        <circle cx="248" cy="186" r="9" fill="#f472b6" opacity="0.5" />
      </g>
      <Sparkles />
    </>
  );
}

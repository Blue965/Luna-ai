import { useEffect, useRef, useState } from "react";
import { Box, RotateCcw, RotateCw } from "lucide-react";

type Point = [number, number, number];
type Face = { points: Point[]; color: string };

function buildIsland() {
  const faces: Face[] = [];
  function block(
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    h: number,
    colors: string[],
  ) {
    const ring = (height: number): Point[] => [
      [x, y, height],
      [x + w, y, height],
      [x + w, y + d, height],
      [x, y + d, height],
    ];
    const lower = ring(z),
      upper = ring(z + h);
    faces.push({ points: upper, color: colors[0] });
    lower.forEach((p, i) => {
      const j = (i + 1) % 4;
      faces.push({
        points: [p, lower[j], upper[j], upper[i]],
        color: colors[1 + (i % 2)],
      });
    });
  }
  function pyramid(
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    colors: string[],
  ) {
    const base: Point[] = [
      [x - r, y - r, z],
      [x + r, y - r, z],
      [x + r, y + r, z],
      [x - r, y + r, z],
    ];
    base.forEach((p, i) =>
      faces.push({
        points: [p, base[(i + 1) % 4], [x, y, z + h]],
        color: colors[i % colors.length],
      }),
    );
  }
  const stone = ["#69678d", "#494564", "#343348"];
  const water = ["#91eeeb", "#39becb", "#217f9b"];
  for (let x = -4; x <= 4; x++)
    for (let y = -3; y <= 3; y++) {
      if ((x * x) / 23 + (y * y) / 14 > 1.04) continue;
      const n = Math.abs(Math.sin(x * 93 + y * 37) * 97) % 1;
      const depth = 1.1 + n * 1.45;
      block(x, y, -depth, 1, 1, depth, stone);
      block(x, y, -0.18, 1, 1, 0.34, ["#ab97ce", "#8b78a2", "#71658e"]);
      const stream = x === (y <= 0 ? 0 : 1);
      block(
        x,
        y,
        0.16,
        1,
        1,
        0.13,
        stream
          ? water
          : [n > 0.5 ? "#b8da9e" : "#a6ca95", "#7fad85", "#72937a"],
      );
      if (stream && y === 3) block(x, 4, -2.6, 0.98, 0.09, 2.89, water);
      if (!stream && n > 0.91)
        block(x + 0.2, y + 0.1, 0.29, 0.33, 0.27, 0.23, stone);
    }
  for (const [x, y, h] of [
    [-2.9, -0.9, 2.4],
    [-2.2, -1.9, 2],
    [-2.8, 1.5, 1.65],
    [3, -1, 2.4],
    [3.1, 0.8, 1.65],
    [2.5, -2, 1.6],
  ]) {
    block(x - 0.13, y - 0.13, 0.29, 0.26, 0.26, 0.65, [
      "#79564e",
      "#705151",
      "#503b41",
    ]);
    for (let i = 0; i < 3; i++)
      pyramid(
        x,
        y,
        0.58 + i * h * 0.25,
        ((0.67 - i * 0.14) * h) / 2,
        h * 0.62,
        ["#97d8ac", "#68af94", "#478a7e", "#80bfa2"],
      );
  }
  const gate = ["#f6cbff", "#b481ed", "#77599f"];
  for (const x of [-1.65, 0.65]) {
    block(x, -1.6, 0.29, 0.62, 0.64, 2.5, gate);
    block(x - 0.1, -1.7, 0.29, 0.82, 0.84, 0.33, stone);
  }
  block(-1.65, -1.6, 2.79, 2.92, 0.64, 0.55, gate);
  for (const [x, y] of [
    [-1, 1.8],
    [2, 2.2],
    [-3, -1.6],
  ]) {
    pyramid(x, y, 0.29, 0.28, 0.96, ["#ffe4fd", "#d487ee", "#ab79dc"]);
    pyramid(x + 0.33, y + 0.12, 0.29, 0.17, 0.56, ["#ead7ff", "#b897e3"]);
  }
  for (const [x, y, z, s] of [
    [-5, 1, -0.7, 0.65],
    [5, -1, -0.9, 0.77],
    [3, 4, -1.8, 0.46],
    [-4, -3, 0.3, 0.48],
  ]) {
    block(x, y, z, s, s, 0.52, ["#bbd3a7", "#7c7595", "#635d7b"]);
    pyramid(x + s / 2, y + s / 2, z, s / 2, -0.82, stone);
  }
  return faces;
}

const faces = buildIsland();

export function Island() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [angle, setAngle] = useState(0);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    function draw() {
      if (!el || !ctx) return;
      const width = el.clientWidth,
        height = el.clientHeight,
        dpr = Math.min(window.devicePixelRatio || 1, 2);
      el.width = Math.round(width * dpr);
      el.height = Math.round(height * dpr);
      ctx.scale(dpr, dpr);
      const a = 0.66 + (angle * Math.PI) / 4,
        scale = Math.min(width / 12.2, height / 8.6);
      const project = ([x, y, z]: Point) => {
        const depth = x * Math.sin(a) + y * Math.cos(a);
        return {
          x: width * 0.5 + (x * Math.cos(a) - y * Math.sin(a)) * scale,
          y: height * 0.52 + (depth * 0.43 - z * 0.9) * scale,
          depth: depth * 0.9 + z * 0.43,
        };
      };
      const projected = faces
        .map((f) => {
          const points = f.points.map(project);
          return {
            points,
            color: f.color,
            depth: points.reduce((sum, p) => sum + p.depth, 0) / points.length,
          };
        })
        .sort((a, b) => a.depth - b.depth);
      for (const f of projected) {
        ctx.beginPath();
        f.points.forEach((p, i) =>
          i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y),
        );
        ctx.closePath();
        ctx.fillStyle = f.color;
        ctx.fill();
        ctx.strokeStyle = f.color;
        ctx.lineWidth = 0.52;
        ctx.stroke();
      }
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    return () => observer.disconnect();
  }, [angle]);
  return (
    <figure className="island-preview">
      <figcaption>
        <Box size={15} /> Aperçu du monde
      </figcaption>
      <canvas
        ref={canvas}
        role="img"
        aria-label="Île flottante en blocs avec un portail mauve, des sapins et une cascade turquoise"
      />
      <div className="island-caption">
        <div>
          <small>MONDE EXEMPLE</small>
          <strong>Îlot astral</strong>
        </div>
        <div className="orbit-controls">
          <button
            aria-label="Pivoter à gauche"
            onClick={() => setAngle((a) => a - 1)}
          >
            <RotateCcw size={16} />
          </button>
          <button
            aria-label="Pivoter à droite"
            onClick={() => setAngle((a) => a + 1)}
          >
            <RotateCw size={16} />
          </button>
        </div>
      </div>
    </figure>
  );
}

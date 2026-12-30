import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  Box,
  BrainCircuit,
  Check,
  ChevronRight,
  CircleDashed,
  ClipboardList,
  Code2,
  Download,
  FileArchive,
  Image as ImageIcon,
  Layers,
  Loader2,
  MonitorPlay,
  Pause,
  Play,
  Plug,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  SquareTerminal,
  Star,
  Wand2,
  Zap,
} from "lucide-react";
import { LunaLogo, LunaMark } from "../logo";
import { StudioDesk } from "../studio-desk";
import { ThumbArt, UgcArt } from "../creation-art";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { SiteHeader, SiteFooter } from "./site-chrome";
import { DESKTOP_DOWNLOAD_URL, DESKTOP_RELEASE_URL, DESKTOP_VERSION } from "@/lib/desktop-download";

const scripts = {
  "ServerScriptService/DriftService": `-- Calcul du score de dérapage
local RunService = game:GetService("RunService")
local car = workspace.Vehicles.DriftCar
local seat = car.DriverSeat

local score = 0
RunService.Heartbeat:Connect(function(dt)
    if not seat.Occupant then
        score = 0
        return
    end

    local velocity = seat.AssemblyLinearVelocity
    local slide = math.abs(velocity:Dot(seat.CFrame.RightVector))
    if slide > 10 then
        score += slide * dt
        car:SetAttribute("DriftScore", math.floor(score))
    end
end)`,
  "StarterGui/DriftHUD/ScoreDisplay": `-- Affichage du score
local car = workspace.Vehicles.DriftCar
local label = script.Parent.Score

local function refresh()
    local points = car:GetAttribute("DriftScore") or 0
    label.Text = string.format("%d PTS", points)
end

car:GetAttributeChangedSignal("DriftScore"):Connect(refresh)
refresh()`,
  "ReplicatedStorage/Modules/RaceConfig": `return {
    laps = 3,
    countdown = 5,
    track = "Tokyo",
}`,
};
const sample = {
  tree: `Workspace [Workspace]
  TokyoCircuit [Model]
    Track [Folder]
    Buildings [Folder]
  Vehicles [Folder]
    DriftCar [Model]
      DriverSeat [VehicleSeat]
      Chassis [Part]
  SpawnLocation [SpawnLocation]
ReplicatedStorage [ReplicatedStorage]
  Modules [Folder]
    RaceConfig [ModuleScript]
ServerScriptService [ServerScriptService]
  DriftService [Script]
StarterGui [StarterGui]
  DriftHUD [ScreenGui]
    Score [TextLabel]
    ScoreDisplay [LocalScript]
Lighting [Lighting]
SoundService [SoundService]`,
  scripts,
  logs: ["Circuit chargé", "DriftCar initialisé", "ScoreDisplay prêt"].map(
    (message, i) => ({
      id: String(i),
      message,
      source: i === 2 ? "Client" : "Serveur",
      level: "Info",
      createdAt: "2026-01-01T14:32:1" + i + "Z",
    }),
  ),
};
const steps = [
  [
    "Analyser le véhicule",
    "Lecture de Workspace/Vehicles/DriftCar",
    "Explorateur",
    "Le siège DriverSeat est utilisé pour mesurer la vitesse latérale.",
  ],
  [
    "Calculer les points de drift",
    "Création de DriftService",
    "Serveur",
    "Le score augmente selon la vitesse latérale du véhicule.",
  ],
  [
    "Afficher le score à l’écran",
    "Ajout de DriftHUD et ScoreDisplay",
    "Interface",
    "Le compteur suit l’attribut DriftScore du véhicule.",
  ],
  [
    "Vérifier les scripts",
    "Vérification des chemins Luau",
    "Analyse",
    "Les deux scripts utilisent le même attribut DriftScore.",
  ],
];

/* ------------------------------------------------------------------ */
/* Hero                                                                */
/* ------------------------------------------------------------------ */

function Hero() {
  return (
    <section className="relative overflow-hidden pb-16 pt-32 sm:pb-24 sm:pt-40" id="top">
      <div className="site-hero-glow" aria-hidden="true" />
      <div className="site-grid-bg" aria-hidden="true" />
      <div className="site-shell relative z-10">
        <div className="mx-auto max-w-3xl text-center">
          <div className="glass inline-flex items-center gap-2.5 rounded-full px-3.5 py-1.5 text-[12px] text-zinc-300">
            <span className="flex size-5 items-center justify-center rounded-full bg-violet-500/20 text-violet-300">
              <Sparkles size={11} />
            </span>
            Luna Desktop · v{DESKTOP_VERSION}
            <span className="hidden text-zinc-500 sm:inline">·</span>
            <span className="hidden text-violet-300 sm:inline">Windows x64</span>
          </div>

          <h1 className="mt-7 text-balance text-[clamp(38px,6.4vw,72px)] font-semibold leading-[0.98] tracking-[-0.055em] text-white">
            Ton studio Roblox et Blender,
            <br />
            <span className="aurora-text">augmenté par l’IA.</span>
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-pretty text-[clamp(15px,1.8vw,18px)] leading-relaxed text-zinc-400">
            Luna Desktop est l’application Windows dédiée : un seul agent IA pour
            écrire le Luau, construire ton jeu dans Roblox Studio, modeler dans
            Blender et exporter ton place en <span className="text-zinc-200">.rbxlx</span>.
          </p>

          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <a
              href={DESKTOP_DOWNLOAD_URL}
              target="_blank"
              rel="noreferrer noopener"
              className="btn-primary !h-12 !px-6 !text-[14.5px]"
            >
              <Download size={17} />
              Télécharger Luna Desktop {DESKTOP_VERSION}
            </a>
            <a href="#demo" className="btn-outline !h-12 !px-5">
              <MonitorPlay size={16} />
              Voir l’aperçu de l’app
            </a>
          </div>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[12.5px] text-zinc-500">
            <span className="inline-flex items-center gap-1.5">
              <Check size={14} className="text-emerald-400" /> Windows 10 / 11
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Check size={14} className="text-emerald-400" /> Ponts MCP Studio &amp; Blender
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Check size={14} className="text-emerald-400" /> Gratuit pendant la bêta
            </span>
          </div>
        </div>

        <ShowcaseWindow />
      </div>
    </section>
  );
}

/**
 * Aperçu visuel de la fenêtre Luna Desktop (statique, aucun appel réseau).
 * Met en avant le chat, le plan vérifié et l’état des ponts MCP Studio/Blender.
 */
function ShowcaseWindow() {
  return (
    <div className="mx-auto mt-14 max-w-[1020px]" aria-hidden="true">
      <div className="desk-frame">
        <div className="showcase-app">
          <div className="showcase-titlebar">
            <span className="showcase-traffic">
              <i />
              <i />
              <i />
            </span>
            <span className="showcase-title">
              <LunaMark className="size-4" /> Luna Desktop
            </span>
            <span className="showcase-title-project">Neon Drift · Roblox Studio</span>
            <span className="showcase-version">v{DESKTOP_VERSION}</span>
          </div>

          <div className="showcase-body">
            <aside className="showcase-side">
              <button className="showcase-new">
                <Sparkles size={13} /> Nouvelle mission
              </button>
              <div className="showcase-side-label">Espace de travail</div>
              <div className="showcase-side-item is-active">
                <Bot size={14} /> Chat Luna
              </div>
              <div className="showcase-side-item">
                <Wand2 size={14} /> Créations visuelles
              </div>
              <div className="showcase-side-item">
                <Code2 size={14} /> Atelier Luau
              </div>
              <div className="showcase-side-item">
                <BrainCircuit size={14} /> Clinique du code
              </div>
              <div className="showcase-side-label">Ponts MCP</div>
              <div className="showcase-bridge is-on">
                <span className="pulse-dot" />
                <Plug size={13} /> Roblox Studio
                <small>connecté</small>
              </div>
              <div className="showcase-bridge is-on">
                <span className="pulse-dot" />
                <Layers size={13} /> Blender MCP
                <small>9876</small>
              </div>
            </aside>

            <div className="showcase-chat">
              <div className="showcase-msg is-user">
                Ajoute un système de drift à ma voiture et crée un décor néon
                dans Blender.
              </div>
              <div className="showcase-msg is-luna">
                <span className="showcase-msg-head">
                  <LunaMark className="size-4" /> Luna
                  <span className="showcase-tag">Plan prêt</span>
                </span>
                <p>
                  J’ai inspecté ton Studio et ta scène Blender. Voici les étapes
                  que je vais appliquer après ton accord :
                </p>
                <ul className="showcase-plan">
                  <li>
                    <Check size={13} /> Lire Workspace/Vehicles/DriftCar
                  </li>
                  <li>
                    <Check size={13} /> Créer DriftService + DriftHUD
                  </li>
                  <li>
                    <Check size={13} /> Blender : modéliser le portique néon
                  </li>
                  <li>
                    <CircleDashed size={13} /> Export .rbxlx
                  </li>
                </ul>
                <div className="showcase-actions">
                  <span className="showcase-accept">
                    <Check size={13} /> Accepter le plan
                  </span>
                  <span className="showcase-refuse">Refuser</span>
                </div>
              </div>
            </div>

            <div className="showcase-rail">
              <div className="showcase-rail-title">Journal en direct</div>
              <div className="showcase-rail-item">
                <Plug size={13} />
                <span>studio_lire_arborescence</span>
                <em>ok</em>
              </div>
              <div className="showcase-rail-item">
                <Box size={13} />
                <span>blender_probe</span>
                <em>ok</em>
              </div>
              <div className="showcase-rail-item">
                <Code2 size={13} />
                <span>studio_inserer_scripts</span>
                <em className="is-run">en cours</em>
              </div>
              <div className="showcase-rail-card">
                <Sparkles size={14} />
                <div>
                  <strong>Un seul Undo</strong>
                  <small>Chaque lot de modifications reste réversible.</small>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Bandeau de chiffres                                                 */
/* ------------------------------------------------------------------ */

const STATS = [
  [DESKTOP_VERSION, "dernière version Windows x64 (.exe)"],
  ["2 ponts", "MCP locaux : Roblox Studio + Blender"],
  ["1 clic", "export .rbxlx avec scripts et primitives"],
  ["0 clé", "exposée côté navigateur"],
];

function StatsBand() {
  return (
    <section className="relative border-y border-white/8 bg-white/[0.015]">
      <div className="site-shell grid grid-cols-2 gap-x-6 gap-y-8 py-10 lg:grid-cols-4">
        {STATS.map(([value, label]) => (
          <div key={label} className="text-center lg:text-left">
            <strong className="block text-[clamp(22px,3vw,32px)] font-semibold tracking-[-0.04em] text-white">
              {value}
            </strong>
            <span className="mt-1 block text-[12.5px] leading-snug text-zinc-500">
              {label}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Section titre réutilisable                                          */
/* ------------------------------------------------------------------ */

function SectionHeading({
  eyebrow,
  title,
  lead,
  center = false,
}: {
  eyebrow: string;
  title: React.ReactNode;
  lead?: React.ReactNode;
  center?: boolean;
}) {
  return (
    <div className={center ? "mx-auto max-w-2xl text-center" : "max-w-2xl"}>
      <span className="site-eyebrow">{eyebrow}</span>
      <h2 className="site-h2 mt-4 text-balance">{title}</h2>
      {lead && <p className={"site-lead" + (center ? " mx-auto" : "")}>{lead}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Démo produit interactive (StudioDesk)                               */
/* ------------------------------------------------------------------ */

function DemoSection() {
  const [done, setDone] = useState(4);
  const [playing, setPlaying] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      if (!mounted.current) return;
      setDone((prev) => {
        if (prev >= steps.length) {
          setPlaying(false);
          return prev;
        }
        const next = prev + 1;
        if (next >= steps.length) setPlaying(false);
        return next;
      });
    }, 1500);
    return () => clearTimeout(timer);
  }, [done, playing]);

  const activity = steps
    .slice(0, done + 1)
    .map(([, label, tool, detail], i) => ({
      id: String(i),
      label,
      detail,
      tool,
      status: i === done ? ("running" as const) : ("ok" as const),
      createdAt: "2026-01-01T14:32:" + [10, 14, 18, 23][i] + "Z",
    }));
  const completed = done === steps.length;
  const toggle = () => {
    if (completed) setDone(0);
    setPlaying((p) => !p);
  };

  return (
    <section id="demo" className="relative py-16 sm:py-24">
      <div className="site-shell">
        <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-end">
          <SectionHeading
            eyebrow="Aperçu interactif"
            title={
              <>
                Un vrai studio, pas une
                <br className="hidden sm:block" /> simple fenêtre de chat.
              </>
            }
            lead="L’Agent Luna lit l’arborescence de ton jeu, propose un plan, écrit les scripts dans l’explorateur et affiche la console — le tout dans Luna Desktop, avec les ponts MCP Studio et Blender."
          />
          <div className="flex flex-wrap gap-2">
            <a href={DESKTOP_DOWNLOAD_URL} target="_blank" rel="noreferrer noopener" className="btn-primary">
              <Download size={15} />
              Télécharger Luna Desktop
            </a>
            <a href="#fonctionnalites" className="btn-ghost">
              Voir les fonctionnalités <ArrowRight size={14} />
            </a>
          </div>
        </div>

        <div className="desk-frame mt-10">
          <div className="desk-frame-inner">
            <StudioDesk
              sample={sample}
              activity={activity}
              header={
                <>
                  <LunaLogo className="text-[18px]" markClassName="size-7" />
                  <span className="desk-divider" />
                  <span className="desk-project">
                    <Box size={16} />
                    Neon Drift
                  </span>
                  <span className="desk-demo">Démo</span>
                  <span className="desk-spacer" />
                  <button
                    className="desk-replay"
                    aria-label={
                      playing
                        ? "Pause"
                        : completed
                          ? "Rejouer la mission"
                          : "Reprendre"
                    }
                    onClick={toggle}
                  >
                    {playing ? (
                      <Pause size={14} />
                    ) : completed ? (
                      <RotateCcw size={14} />
                    ) : (
                      <Play size={14} />
                    )}
                    {playing
                      ? "Pause"
                      : completed
                        ? "Rejouer la mission"
                        : "Reprendre"}
                  </button>
                </>
              }
              main={
                <img
                  className="desk-scene"
                  src="/neon-drift.jpg"
                  alt="Illustration du circuit Neon Drift au crépuscule, avec une voiture turquoise sur une autoroute de Tokyo"
                />
              }
              assistant={
                <>
                  <div className="desk-heading">
                    <LunaMark className="size-5" />
                    Agent Luna
                    <span className="desk-spacer" />
                    <span className="desk-muted">Exemple</span>
                  </div>
                  <div className="sample-chat scrollbar-thin">
                    <div className="sample-question">
                      Ajoute un système de drift à ma voiture avec un compteur de
                      points à l’écran.
                    </div>
                    <h2>
                      <LunaMark className="size-5" />
                      Luna AI
                    </h2>
                    <p>
                      Je vais utiliser la vitesse latérale de la voiture pour
                      calculer les points et mettre à jour le compteur en temps
                      réel.
                    </p>
                    <section className="sample-plan">
                      <h3>
                        <ClipboardList size={15} />
                        Plan d’action <span className="desk-spacer" />
                        <small>
                          {Math.min(done, steps.length)} / {steps.length}
                        </small>
                      </h3>
                      <progress
                        value={Math.min(done, steps.length)}
                        max={steps.length}
                      />
                      {steps.map(([label, , , detail], i) => (
                        <details key={label}>
                          <summary>
                            {i < done ? (
                              <Check size={15} />
                            ) : i === done && playing ? (
                              <Loader2 className="animate-spin" size={15} />
                            ) : (
                              <CircleDashed size={15} />
                            )}
                            {label}
                            <ChevronRight size={13} />
                          </summary>
                          <p>{detail}</p>
                        </details>
                      ))}
                    </section>
                    {completed && (
                      <p>
                        Le compteur est prêt. Tu peux lire{" "}
                        <strong>DriftService</strong> et{" "}
                        <strong>ScoreDisplay</strong> dans l’explorateur.
                      </p>
                    )}
                  </div>
                </>
              }
              status={
                <>
                  <span>
                    <SquareTerminal size={13} />
                    Projet de démonstration
                  </span>
                  <span className="desk-spacer" />
                  <a href="/privacy">Confidentialité</a>
                  <a href="/terms">Conditions</a>
                </>
              }
            />
          </div>
        </div>

        <p className="mt-4 text-center text-[12px] text-zinc-500">
          Démo locale : aucune connexion à Roblox Studio ni à Blender n’est
          effectuée. Le projet Neon Drift et sa console sont simulés.
        </p>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Fonctionnalités (bento)                                             */
/* ------------------------------------------------------------------ */

function FeaturesSection() {
  return (
    <section id="fonctionnalites" className="relative py-16 sm:py-24">
      <div className="site-hero-glow opacity-40" aria-hidden="true" />
      <div className="site-shell relative z-10">
        <SectionHeading
          eyebrow="Tout-en-un"
          title={
            <>
              Une app Windows, deux ponts MCP,
              <br className="hidden sm:block" /> toute ta création au même endroit.
            </>
          }
          lead="Luna Desktop réunit l’agent IA, les visuels, l’export .rbxlx et les ponts locaux vers Roblox Studio et Blender — sans plugin Lua à installer."
        />

        <div className="mt-12 grid gap-4 lg:grid-cols-3">
          {/* Agent Luna */}
          <article className="feature-card p-6 sm:p-8 lg:col-span-2">
            <div className="grid gap-8 lg:grid-cols-[1.05fr_1fr] lg:items-center">
              <div>
                <span className="feature-icon">
                  <BrainCircuit size={18} />
                </span>
                <h3 className="mt-5 text-[22px] font-semibold tracking-[-0.03em] text-white sm:text-[26px]">
                  Agent Luna + plans vérifiés
                </h3>
                <p className="mt-3 max-w-md text-[14px] leading-relaxed text-zinc-400">
                  Un partenaire de dev qui lit ton projet, raisonne, propose un
                  plan clair et n’écrit rien tant que tu ne l’as pas accepté.
                  Mode Thinking, consignes apprises et historique de missions.
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  <span className="mode-chip !h-9">
                    <Check size={13} /> Plan validé avant toute modification
                  </span>
                  <span className="mode-chip !h-9">
                    <Sparkles size={13} /> Mission Thinking
                  </span>
                </div>
              </div>
              <div className="space-y-2 rounded-xl border border-white/8 bg-black/30 p-3 text-[12px]">
                {[
                  ["Lire l’arborescence Studio", true],
                  ["Créer DriftService", true],
                  ["Ajouter DriftHUD", true],
                  ["Modéliser le portique dans Blender", false],
                ].map(([label, ok]) => (
                  <div key={String(label)} className="flex items-center gap-2 text-zinc-300">
                    {ok ? (
                      <Check size={14} className="text-emerald-400" />
                    ) : (
                      <CircleDashed size={14} className="text-violet-300" />
                    )}
                    {label}
                  </div>
                ))}
              </div>
            </div>
          </article>

          {/* Blender MCP */}
          <article className="feature-card flex flex-col p-6 sm:p-7">
            <span className="feature-icon">
              <Layers size={18} />
            </span>
            <h3 className="mt-5 text-[20px] font-semibold tracking-[-0.03em] text-white">
              Blender MCP
            </h3>
            <p className="mt-3 text-[13.5px] leading-relaxed text-zinc-400">
              Luna pilote ta scène Blender via l’add-on Blender MCP (port 9876) et
              le lanceur « uvx blender-mcp ». Scripts Python relus avant exécution.
            </p>
            <div className="mt-5 rounded-xl border border-white/8 bg-black/30 p-3 font-mono text-[11.5px] text-zinc-300">
              <div className="text-violet-300">$ uvx blender-mcp</div>
              <div className="mt-1 text-emerald-300">● Blender MCP connecté · 9876</div>
            </div>
            <a href="#blender" className="btn-ghost mt-4 -ml-2 !h-8 !text-[12.5px] !text-violet-300">
              Découvrir Blender MCP <ArrowRight size={14} />
            </a>
          </article>

          {/* Studio MCP */}
          <article className="feature-card p-6 sm:p-7">
            <span className="feature-icon">
              <Plug size={18} />
            </span>
            <h3 className="mt-5 text-[20px] font-semibold tracking-[-0.03em] text-white">
              Pont Roblox Studio MCP
            </h3>
            <p className="mt-3 text-[13.5px] leading-relaxed text-zinc-400">
              Lecture de la hiérarchie et des scripts, insertion groupée,
              multi-édition exacte avec un seul Undo, console et playtests —
              pilotés en local par Luna Desktop.
            </p>
            <a href="#studio" className="btn-ghost mt-4 -ml-2 !h-8 !text-[12.5px] !text-violet-300">
              Découvrir Studio MCP <ArrowRight size={14} />
            </a>
          </article>

          {/* App Windows native */}
          <article className="feature-card p-6 sm:p-7">
            <span className="feature-icon">
              <MonitorPlay size={18} />
            </span>
            <h3 className="mt-5 text-[20px] font-semibold tracking-[-0.03em] text-white">
              Application Windows dédiée
            </h3>
            <p className="mt-3 text-[13.5px] leading-relaxed text-zinc-400">
              Une fenêtre Tauri légère : chat Luna, historique de conversations,
              Créations visuelles, Atelier Luau et Clinique du code réunis.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {["Tauri 2", "Windows x64", DESKTOP_VERSION].map((tag) => (
                <span key={tag} className="mode-chip !h-8">
                  <Zap size={12} /> {tag}
                </span>
              ))}
            </div>
          </article>

          {/* Créations visuelles */}
          <article className="feature-card p-6 sm:p-7">
            <span className="feature-icon">
              <ImageIcon size={18} />
            </span>
            <h3 className="mt-5 text-[20px] font-semibold tracking-[-0.03em] text-white">
              Miniatures &amp; items UGC
            </h3>
            <p className="mt-3 text-[13.5px] leading-relaxed text-zinc-400">
              Des visuels 16:9 pour tes miniatures de jeux et 1:1 pour tes items
              UGC et meshes, générés à partir d’une simple description.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <div className="gallery-card aspect-video overflow-hidden rounded-xl">
                <ThumbArt variant="lava" />
              </div>
              <div className="gallery-card aspect-square overflow-hidden rounded-xl">
                <UgcArt variant="wings" />
              </div>
            </div>
          </article>

          {/* Export + outils */}
          <article className="feature-card p-6 sm:p-7">
            <span className="feature-icon">
              <FileArchive size={18} />
            </span>
            <h3 className="mt-5 text-[20px] font-semibold tracking-[-0.03em] text-white">
              Export .rbxlx authentique
            </h3>
            <p className="mt-3 text-[13.5px] leading-relaxed text-zinc-400">
              Récupère ton jeu sous forme de place XML valide : scripts Luau
              complets, parties et modèles inclus, aucun asset externe inventé.
              Tu ouvres le fichier dans Studio et tu joues.
            </p>
            <div className="mt-5 flex items-center gap-3 rounded-xl border border-white/8 bg-black/30 px-3.5 py-3 font-mono text-[12px]">
              <FileArchive size={17} className="text-violet-300" />
              <span className="flex-1 text-zinc-200">neon-drift.rbxlx</span>
              <span className="rounded-full bg-emerald-400/10 px-2 py-0.5 text-[10.5px] text-emerald-300">
                validé
              </span>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Pont Studio MCP                                                     */
/* ------------------------------------------------------------------ */

const STUDIO_FEATURES = [
  "Lecture de l’arborescence et des scripts du projet ouvert",
  "Insertion groupée de scripts et d’objets en un seul Undo",
  "Multi-édition avec vérification du code source courant et rollback",
  "Console, logs et playtests déclenchés depuis le chat Luna",
];

function StudioBridgeSection() {
  return (
    <section id="studio" className="relative border-y border-white/8 bg-white/[0.015] py-16 sm:py-24">
      <div className="site-shell grid items-center gap-10 lg:grid-cols-[1.05fr_0.95fr]">
        <div>
          <SectionHeading
            eyebrow="Roblox Studio MCP"
            title={
              <>
                Ton Studio ouvert,
                <br className="hidden sm:block" /> piloté par Luna Desktop.
              </>
            }
            lead="Plus de plugin Lua à télécharger ni à mettre à jour. Luna Desktop ouvre un pont MCP local vers Roblox Studio, s’authentifie avec ton code de jumelage personnel et attend ton accord avant chaque modification."
          />
          <ul className="mt-7 space-y-3">
            {STUDIO_FEATURES.map((feature) => (
              <li key={feature} className="flex items-start gap-3 text-[13.5px] leading-relaxed text-zinc-300">
                <Check size={16} className="mt-0.5 shrink-0 text-emerald-400" />
                {feature}
              </li>
            ))}
          </ul>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href={DESKTOP_DOWNLOAD_URL} target="_blank" rel="noreferrer noopener" className="btn-primary">
              <Download size={15} /> Télécharger Luna Desktop
            </a>
            <a href="#faq" className="btn-outline">
              Voir la FAQ <ArrowRight size={14} />
            </a>
          </div>
        </div>

        <div className="feature-card p-5 sm:p-6">
          <div className="flex items-center justify-between text-[12px] text-zinc-400">
            <span className="inline-flex items-center gap-2">
              <span className="pulse-dot" /> Studio MCP connecté
            </span>
            <span className="font-mono text-zinc-500">LUNA-7F3K</span>
          </div>
          <div className="mt-4 space-y-3 font-mono text-[11.5px]">
            <div className="rounded-xl border border-white/8 bg-black/30 p-3">
              <div className="text-zinc-500"># lecture du projet</div>
              <div className="mt-1 text-zinc-200">studio_lire_arborescence</div>
              <div className="mt-1 text-emerald-300">
                → Workspace/Vehicles/DriftCar · 42 objets
              </div>
            </div>
            <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.05] p-3">
              <div className="text-zinc-500"># plan accepté par l’utilisateur</div>
              <div className="mt-1 text-zinc-200">studio_inserer_scripts</div>
              <div className="mt-1 text-emerald-300">
                → 2 scripts insérés · 1 Undo disponible
              </div>
            </div>
            <div className="rounded-xl border border-white/8 bg-black/30 p-3">
              <div className="text-zinc-500"># vérification</div>
              <div className="mt-1 text-zinc-200">studio_logs</div>
              <div className="mt-1 text-zinc-400">→ 0 erreur · playtest prêt</div>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-3 rounded-xl border border-white/8 bg-black/30 px-3.5 py-3 text-[12px] text-zinc-400">
            <ShieldCheck size={16} className="text-violet-300" />
            Chaque action passe par un plan accepté ou une revue explicite.
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Pont Blender MCP                                                    */
/* ------------------------------------------------------------------ */

const BLENDER_FEATURES = [
  "Inspection de la scène, des objets et des matériaux ouverts dans Blender",
  "Création et modification de géométrie, lumières, caméras et matériaux",
  "Scripts Python relus avant exécution avec reçu anti-rejeu",
  "Outils blender_* exposés à l’agent dans le même chat que Roblox Studio",
];

function BlenderBridgeSection() {
  return (
    <section id="blender" className="relative py-16 sm:py-24">
      <div className="site-hero-glow opacity-40" aria-hidden="true" />
      <div className="site-shell relative z-10 grid items-center gap-10 lg:grid-cols-[0.95fr_1.05fr]">
        <div className="feature-card p-5 sm:p-6 lg:order-1">
          <div className="flex items-center justify-between text-[12px] text-zinc-400">
            <span className="inline-flex items-center gap-2">
              <span className="pulse-dot" /> Blender MCP · port 9876
            </span>
            <span className="rounded-full border border-violet-400/30 bg-violet-500/10 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wider text-violet-200">
              Nouveau
            </span>
          </div>
          <div className="mt-4 rounded-xl border border-white/8 bg-black/30 p-3 font-mono text-[11.5px]">
            <div className="text-zinc-500"># lancer le serveur MCP Blender</div>
            <div className="mt-1 text-violet-300">$ uvx blender-mcp</div>
            <div className="mt-1 text-emerald-300">MCP Blender en écoute sur 127.0.0.1:9876</div>
          </div>
          <div className="mt-3 rounded-xl border border-white/8 bg-black/30 p-3 font-mono text-[11.5px]">
            <div className="text-zinc-500"># demande dans le chat Luna</div>
            <div className="mt-1 text-zinc-200">
              « Crée un portique néon cyan au-dessus de la piste et ajoute une
              caméra cinématique. »
            </div>
            <div className="mt-2 text-zinc-400">
              blender_probe → blender_call_tool
            </div>
            <div className="mt-1 text-emerald-300">
              → 1 objet créé · matériau émissif ajouté · scène sauvegardée
            </div>
          </div>
          <div className="mt-4 flex items-center gap-3 rounded-xl border border-white/8 bg-black/30 px-3.5 py-3 text-[12px] text-zinc-400">
            <ShieldCheck size={16} className="text-violet-300" />
            Le code Python libre est affiché, relu et approuvé localement avant exécution.
          </div>
        </div>

        <div className="lg:order-2">
          <SectionHeading
            eyebrow="Blender MCP"
            title={
              <>
                La 3D aussi,
                <br className="hidden sm:block" /> directement depuis Luna.
              </>
            }
            lead="Branche Blender sur Luna Desktop avec l’add-on Blender MCP et le lanceur uvx. L’agent peut lire ta scène, proposer un plan puis créer ou ajuster tes modèles et tes matériaux sans quitter le chat."
          />
          <ol className="mt-7 space-y-3">
            <li className="flex gap-3 text-[13.5px] leading-relaxed text-zinc-300">
              <span className="step-number mt-0.5">01</span>
              <span>Installe uv puis lance <code className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[12px] text-violet-200">uvx blender-mcp</code>.</span>
            </li>
            <li className="flex gap-3 text-[13.5px] leading-relaxed text-zinc-300">
              <span className="step-number mt-0.5">02</span>
              <span>Dans Blender, active l’add-on <strong className="text-zinc-100">Blender MCP</strong> (port 9876).</span>
            </li>
            <li className="flex gap-3 text-[13.5px] leading-relaxed text-zinc-300">
              <span className="step-number mt-0.5">03</span>
              <span>Ouvre le panneau Blender de Luna Desktop : le pont passe au vert et les outils <code className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[12px] text-violet-200">blender_*</code> sont disponibles.</span>
            </li>
          </ol>
          <ul className="mt-6 space-y-3">
            {BLENDER_FEATURES.map((feature) => (
              <li key={feature} className="flex items-start gap-3 text-[13.5px] leading-relaxed text-zinc-300">
                <Check size={16} className="mt-0.5 shrink-0 text-emerald-400" />
                {feature}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Galerie des créations                                               */
/* ------------------------------------------------------------------ */

const THUMB_SHOWCASE: Array<{
  variant: "lava" | "pets" | "tycoon";
  title: string;
  kind: string;
}> = [
  { variant: "lava", title: "Lava Leap", kind: "Obby" },
  { variant: "pets", title: "Pet Haven", kind: "Simulateur" },
  { variant: "tycoon", title: "Neon Tycoon", kind: "Tycoon" },
];

const UGC_SHOWCASE: Array<{
  variant: "wings" | "hoodie" | "halo" | "dragon";
  title: string;
  tag: string;
}> = [
  { variant: "wings", title: "Ailes de cristal", tag: "Dos · Épique" },
  { variant: "hoodie", title: "Hoodie Neon", tag: "Vêtement · Rare" },
  { variant: "halo", title: "Couronne solaire", tag: "Tête · Légendaire" },
  { variant: "dragon", title: "Bébé dragon", tag: "Compagnon · Épique" },
];

function CreationsShowcase() {
  return (
    <section id="creations" className="relative border-y border-white/8 bg-white/[0.015] py-16 sm:py-24">
      <div className="site-shell">
        <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-end">
          <SectionHeading
            eyebrow="Créations visuelles"
            title={
              <>
                Des visuels qui donnent envie
                <br className="hidden sm:block" /> de cliquer.
              </>
            }
            lead="Miniatures de jeux et concepts d’items UGC générés depuis l’onglet Créations de Luna Desktop. Choisis une inspiration, ajuste le prompt et télécharge ton image."
          />
          <a href={DESKTOP_DOWNLOAD_URL} target="_blank" rel="noreferrer noopener" className="btn-primary">
            <Wand2 size={15} />
            Essayer dans Luna Desktop
          </a>
        </div>

        <div className="mt-12">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-[13px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
              Miniatures de jeux · 16:9
            </h3>
            <span className="text-[12px] text-zinc-500">3 exemples</span>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {THUMB_SHOWCASE.map((item) => (
              <div key={item.variant} className="gallery-card aspect-video text-left">
                <ThumbArt variant={item.variant} />
                <span className="gallery-overlay flex items-end justify-between gap-3 text-left">
                  <span>
                    <small className="block text-[10.5px] font-semibold uppercase tracking-[0.14em] text-violet-300">
                      {item.kind}
                    </small>
                    <strong className="mt-0.5 block text-[15px] font-semibold text-white">
                      {item.title}
                    </strong>
                  </span>
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white">
                    <ArrowUpRight size={15} />
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-12">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-[13px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
              Items UGC &amp; meshes · 1:1
            </h3>
            <span className="text-[12px] text-zinc-500">4 exemples</span>
          </div>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {UGC_SHOWCASE.map((item) => (
              <div key={item.variant} className="gallery-card aspect-square text-left">
                <UgcArt variant={item.variant} />
                <span className="gallery-overlay block text-left">
                  <small className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-cyan-300">
                    {item.tag}
                  </small>
                  <strong className="mt-0.5 block text-[13.5px] font-semibold text-white">
                    {item.title}
                  </strong>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Comment ça marche                                                   */
/* ------------------------------------------------------------------ */

const HOW_STEPS = [
  {
    icon: Download,
    title: "Télécharge Luna Desktop",
    text: `Récupère l’exécutable Windows x64 v${DESKTOP_VERSION}, lance-le et connecte-toi à ton compte Luna.`,
  },
  {
    icon: Plug,
    title: "Branche Studio et Blender",
    text: "Luna Desktop rejoint ton Roblox Studio via le pont MCP et Blender via l’add-on Blender MCP.",
  },
  {
    icon: ClipboardList,
    title: "Décris, valide le plan",
    text: "L’agent inspecte ta scène, propose un plan détaillé et n’applique rien sans ton accord.",
  },
  {
    icon: FileArchive,
    title: "Exporte, publie, partage",
    text: "Télécharge ton place .rbxlx ou tes visuels, itère avec Luna et publie ton expérience Roblox.",
  },
];

function HowItWorks() {
  return (
    <section className="relative py-16 sm:py-24">
      <div className="site-shell">
        <SectionHeading
          eyebrow="Comment ça marche"
          title="Quatre étapes, zéro friction."
          lead="Pas de plugin Lua ni de configuration complexe : tu télécharges Luna Desktop, tu branches tes outils et tu parles à Luna."
          center
        />
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {HOW_STEPS.map((step, index) => (
            <article
              key={step.title}
              className="rounded-2xl border border-white/8 bg-[#0c0c14] p-5"
            >
              <div className="flex items-center justify-between">
                <span className="step-number">0{index + 1}</span>
                <span className="feature-icon !mt-0">
                  <step.icon size={17} />
                </span>
              </div>
              <h3 className="mt-5 text-[15.5px] font-semibold tracking-[-0.02em] text-white">
                {step.title}
              </h3>
              <p className="mt-2 text-[13px] leading-relaxed text-zinc-400">
                {step.text}
              </p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Avis                                                                */
/* ------------------------------------------------------------------ */

const TESTIMONIALS = [
  {
    name: "Maëlle R.",
    role: "Créatrice d'obbys · 1,2 M de visites",
    color: "from-violet-500 to-fuchsia-500",
    quote:
      "Je décris une idée d’obstacle, Luna me sort le script et l’HUD déjà propre. Je passe mes soirées à créer au lieu de déboguer.",
  },
  {
    name: "Yanis B.",
    role: "Dev Luau · Studio Indigo",
    color: "from-cyan-500 to-sky-600",
    quote:
      "Le plan d’action avant écriture change tout : je vois exactement ce qui va être modifié dans Studio et j’accepte étape par étape.",
  },
  {
    name: "Sofia K.",
    role: "Designer UGC & 3D · 40+ accessoires",
    color: "from-amber-400 to-orange-500",
    quote:
      "Les miniatures, les items UGC et maintenant les scènes Blender me font gagner des heures. Je pars d’une idée floue et j’obtiens un visuel publiable.",
  },
];

function Testimonials() {
  return (
    <section className="relative border-t border-white/8 py-16 sm:py-24">
      <div className="site-shell">
        <SectionHeading
          eyebrow="Ils créent avec Luna"
          title="Des créateurs, pas des démos."
          lead="Obbys, simulateurs, tycoons, boutiques UGC et décors 3D : Luna Desktop accompagne les projets de toutes tailles."
        />
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {TESTIMONIALS.map((item) => (
            <figure
              key={item.name}
              className="flex flex-col rounded-2xl border border-white/8 bg-gradient-to-b from-white/[0.045] to-white/[0.015] p-6"
            >
              <div className="flex gap-0.5 text-amber-300" aria-label="5 étoiles">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star key={i} size={13} fill="currentColor" />
                ))}
              </div>
              <blockquote className="mt-4 flex-1 text-[14px] leading-relaxed text-zinc-200">
                « {item.quote} »
              </blockquote>
              <figcaption className="mt-6 flex items-center gap-3">
                <span
                  className={`flex size-9 items-center justify-center rounded-full bg-gradient-to-br ${item.color} text-[12px] font-semibold text-white`}
                >
                  {item.name.slice(0, 2)}
                </span>
                <span>
                  <strong className="block text-[13px] text-white">{item.name}</strong>
                  <small className="block text-[11.5px] text-zinc-500">{item.role}</small>
                </span>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* FAQ                                                                 */
/* ------------------------------------------------------------------ */

const FAQ_ITEMS = [
  {
    q: "Luna Desktop est-il gratuit ?",
    a: "Oui. Pendant la bêta ouverte, tu peux créer un compte et utiliser l’Agent Luna, l’Atelier Luau, la Clinique du code, les Créations visuelles et les ponts MCP Studio et Blender sans carte bancaire. Les limites d’utilisation protègent le service contre les abus.",
  },
  {
    q: "Comment installer Luna Desktop sur Windows ?",
    a: `Télécharge l’exécutable Luna-Desktop-${DESKTOP_VERSION}-windows-x64.exe depuis la dernière release, lance-le puis connecte-toi avec ton compte Luna.`,
  },
  {
    q: "Comment Luna se connecte-il à mon Roblox Studio ?",
    a: "Luna Desktop embarque un pont MCP local. Une fois connecté à ton compte, il rejoint ton Studio ouvert avec ton code de jumelage personnel : lecture de la hiérarchie et des scripts, insertion, multi-édition avec un seul Undo, console et playtests.",
  },
  {
    q: "Le plugin Lua LunaStudio est-il encore nécessaire ?",
    a: "Non. Le plugin Lua a été retiré : Luna Desktop le remplace entièrement via son pont MCP local, sans fichier à copier dans Studio ni code à mettre à jour.",
  },
  {
    q: "Comment activer Blender MCP ?",
    a: "Installe uv, lance « uvx blender-mcp », puis active l’add-on Blender MCP dans Blender (port 9876). Ouvre le panneau Blender de Luna Desktop : le pont passe au vert et Luna peut lire ta scène, proposer un plan et appliquer des modifications après ton accord.",
  },
  {
    q: "Que contient l’export .rbxlx ?",
    a: "L’export produit un fichier de place Roblox XML valide, avec les scripts Luau complets et les primitives du jeu construits par Luna. Aucun asset externe inventé n’est référencé : tu importes le fichier directement dans Studio.",
  },
  {
    q: "Mes scripts et mes conversations sont-ils isolés ?",
    a: "Oui. Chaque conversation, chaque modification Studio/Blender et chaque export est rattaché à ton compte. Les jetons de session sont vérifiés côté serveur, les fichiers exportés ne sont téléchargeables que par leur propriétaire, et aucune clé d’IA n’est exposée au navigateur.",
  },
];

function FaqSection() {
  return (
    <section id="faq" className="relative border-t border-white/8 py-16 sm:py-24">
      <div className="site-shell grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
        <div>
          <span className="site-eyebrow">FAQ</span>
          <h2 className="site-h2 mt-4">Questions fréquentes.</h2>
          <p className="site-lead">
            Tout ce qu’il faut savoir sur Luna Desktop, les ponts MCP Studio et
            Blender et l’export .rbxlx. Une autre question ?{" "}
            <a
              href="mailto:bonjour@luna-ai.app"
              className="text-violet-300 underline decoration-violet-400/40 underline-offset-4 hover:text-violet-200"
            >
              Écris-nous
            </a>
            .
          </p>
        </div>
        <div>
          <Accordion type="single" collapsible className="w-full">
            {FAQ_ITEMS.map((item, index) => (
              <AccordionItem
                key={item.q}
                value={`item-${index}`}
                className="faq-item border-white/8"
              >
                <AccordionTrigger className="faq-trigger hover:no-underline">
                  {item.q}
                </AccordionTrigger>
                <AccordionContent className="faq-content">
                  <p className="pb-2 pr-8">{item.a}</p>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* CTA finale                                                          */
/* ------------------------------------------------------------------ */

function FinalCta() {
  return (
    <section id="telecharger" className="pb-20 pt-4 sm:pb-28">
      <div className="site-shell">
        <div className="cta-panel">
          <div className="site-hero-glow !absolute opacity-60" aria-hidden="true" />
          <div className="relative z-10 mx-auto max-w-2xl">
            <LunaMark className="mx-auto size-12" />
            <h2 className="mt-5 text-balance text-[clamp(28px,4.4vw,46px)] font-semibold leading-[1.04] tracking-[-0.05em] text-white">
              Installe Luna Desktop et
              <span className="aurora-text"> commence à créer.</span>
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-[14.5px] leading-relaxed text-zinc-400">
              Version {DESKTOP_VERSION} pour Windows x64, avec Roblox Studio MCP et Blender MCP
              intégrés. Gratuit pendant la bêta.
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <a
                href={DESKTOP_DOWNLOAD_URL}
                target="_blank"
                rel="noreferrer noopener"
                className="btn-primary !h-11 !px-6 !text-[14px]"
              >
                <Download size={16} /> Télécharger Luna Desktop {DESKTOP_VERSION}
              </a>
              <a href="/desktop" className="btn-outline !h-11 !px-5">
                Ouvrir dans le navigateur <ArrowUpRight size={15} />
              </a>
            </div>
            <p className="mt-4 text-[12px] text-zinc-500">
              <a
                href={DESKTOP_RELEASE_URL}
                target="_blank"
                rel="noreferrer noopener"
                className="underline decoration-white/20 underline-offset-4 hover:text-zinc-300"
              >
                Notes de version sur GitHub
              </a>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export function LandingPage() {
  return (
    <div className="site">
      <SiteHeader />
      <main>
        <Hero />
        <StatsBand />
        <DemoSection />
        <FeaturesSection />
        <StudioBridgeSection />
        <BlenderBridgeSection />
        <CreationsShowcase />
        <HowItWorks />
        <Testimonials />
        <FaqSection />
        <FinalCta />
      </main>
      <SiteFooter />
    </div>
  );
}

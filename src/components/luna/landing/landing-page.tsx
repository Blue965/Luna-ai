import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUp,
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
  Infinity as InfinityIcon,
  Layers,
  Loader2,
  Package,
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
import { useLunaStore } from "@/hooks/use-luna-store";
import { SiteHeader, SiteFooter } from "./site-chrome";
import { useStartLuna, type StartMode } from "./use-start-luna";
import { DESKTOP_DOWNLOAD_URL } from "@/lib/desktop-download";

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

const HERO_SUGGESTIONS: Record<
  StartMode,
  Array<{ label: string; prompt: string }>
> = {
  mission: [
    {
      label: "Système de pets avec raretés",
      prompt:
        "Ajoute un système de pets avec raretés, œufs à éclore et inventaire sauvegardé en DataStore",
    },
    {
      label: "Mini-jeu obby complet",
      prompt:
        "Crée un mini-jeu obby complet avec checkpoints, chrono, classement et GUI soignée",
    },
    {
      label: "Boutique Robux sécurisée",
      prompt:
        "Construis une boutique de Game Passes avec vérification serveur et interface animée",
    },
  ],
  thumbnail: [
    {
      label: "Obby volcanique",
      prompt:
        "Obby volcanique : un avatar saute par-dessus la lave avec un coffre au trésor",
    },
    {
      label: "Simulateur de pets",
      prompt:
        "Simulateur d'animaux mignons : un œuf géant magique s'ouvre dans des rayons lumineux",
    },
    {
      label: "Tycoon cyberpunk",
      prompt:
        "Tycoon cyberpunk néon : des bâtiments violets et cyan sous une lune géante",
    },
  ],
  ugc: [
    {
      label: "Ailes de cristal",
      prompt:
        "Ailes de cristal translucides bleu cyan et violet avec un halo irisé",
    },
    {
      label: "Hoodie cyberpunk",
      prompt:
        "Hoodie cyberpunk sombre avec bandes néon violettes et capuche lumineuse",
    },
    {
      label: "Bébé dragon",
      prompt:
        "Bébé dragon violet mignon aux ailes cyan et aux cornes dorées",
    },
  ],
};

const MODES: Array<{
  id: StartMode;
  label: string;
  icon: React.ComponentType<{ size?: number }>;
  placeholder: string;
}> = [
  {
    id: "mission",
    label: "Agent Luna",
    icon: Bot,
    placeholder:
      "Décris ton idée de jeu ou de script : « Ajoute un système de drift avec compteur à l'écran… »",
  },
  {
    id: "thumbnail",
    label: "Miniature",
    icon: ImageIcon,
    placeholder:
      "Décris ta miniature Roblox : « Obby volcanique, un avatar saute au-dessus de la lave… »",
  },
  {
    id: "ugc",
    label: "Item UGC",
    icon: Package,
    placeholder:
      "Décris ton item UGC : « Ailes de cristal cyan et violet, reflets irisés, fond sombre… »",
  },
];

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
    role: "Designer UGC · 40+ accessoires",
    color: "from-amber-400 to-orange-500",
    quote:
      "Les miniatures et les concepts d’items UGC me font gagner des heures. Je pars d’une idée floue et j’obtiens un visuel publiable.",
  },
];

const FAQ_ITEMS = [
  {
    q: "Luna AI est-il gratuit ?",
    a: "Oui. Pendant la bêta ouverte, tu peux créer un compte et utiliser l’Agent Luna, l’Atelier Luau, la Clinique du code et les Créations visuelles sans carte bancaire. Les limites d’utilisation protègent le service contre les abus.",
  },
  {
    q: "Comment Luna agit-il dans mon Roblox Studio ?",
    a: "Tu installes le plugin officiel Luna, tu colles le code de jumelage affiché dans Paramètres, et ton Studio ouvert devient accessible depuis le site : lecture de l’arborescence, insertion de scripts, modifications multiples avec un seul Undo et lecture de la console après playtest.",
  },
  {
    q: "Les items UGC et les miniatures sont-ils vraiment générés ?",
    a: "Oui : l’onglet Créations envoie ta description à un modèle de génération d’images et te renvoie une image en 16:9 pour les miniatures de jeux ou en 1:1 pour les items UGC et meshes. Tu peux la télécharger et réutiliser le prompt complet.",
  },
  {
    q: "Que contient l’export .rbxlx ?",
    a: "L’export produit un fichier de place Roblox XML valide, avec les scripts Luau complets et les primitives du jeu construits par Luna. Aucun asset externe inventé n’est référencé : tu importes le fichier directement dans Studio.",
  },
  {
    q: "Pourquoi Luna affiche-t-il un plan avant d’écrire du code ?",
    a: "Pour que tu gardes le contrôle. Toute modification dans Studio exige un plan que tu acceptes. Tu peux relire chaque étape, refuser avec un commentaire et laisser Luna s’arrêter proprement sans toucher à ton projet.",
  },
  {
    q: "Mes scripts et mes conversations sont-ils isolés ?",
    a: "Oui. Chaque conversation et chaque modification Studio est rattachée à ton compte. Les jetons de session sont vérifiés côté serveur, les fichiers exportés ne sont téléchargeables que par leur propriétaire, et aucune clé d’IA n’est exposée au navigateur.",
  },
];

/* ------------------------------------------------------------------ */
/* Hero                                                                */
/* ------------------------------------------------------------------ */

function Hero() {
  const { start } = useStartLuna();
  const [mode, setMode] = useState<StartMode>("mission");
  const [draft, setDraft] = useState("");
  const activeMode = MODES.find((m) => m.id === mode) ?? MODES[0];
  const suggestions = HERO_SUGGESTIONS[mode];

  const submit = (prompt = draft, targetMode = mode) => {
    start(targetMode, prompt);
  };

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
            Nouveau · Miniatures de jeux &amp; items UGC générés par IA
            <span className="hidden text-zinc-500 sm:inline">·</span>
            <span className="hidden text-violet-300 sm:inline">Bêta ouverte</span>
          </div>

          <h1 className="mt-7 text-balance text-[clamp(38px,6.4vw,72px)] font-semibold leading-[0.98] tracking-[-0.055em] text-white">
            Ton studio Roblox,
            <br />
            <span className="aurora-text">augmenté par l’IA.</span>
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-pretty text-[clamp(15px,1.8vw,18px)] leading-relaxed text-zinc-400">
            Décris ton idée. Luna écrit le Luau, construit ton jeu dans Roblox
            Studio via le plugin officiel, génère tes miniatures, tes items UGC
            et exporte ton place en <span className="text-zinc-200">.rbxlx</span>.
          </p>
        </div>

        <div className="hero-composer mx-auto mt-10 max-w-[820px] text-left">
          <div className="hero-composer-inner">
            <textarea
              aria-label="Ta demande pour Luna"
              placeholder={activeMode.placeholder}
              maxLength={4000}
              rows={3}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            <div className="flex flex-wrap items-center gap-2 pt-2">
              {MODES.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="mode-chip"
                    aria-pressed={mode === item.id}
                    onClick={() => setMode(item.id)}
                  >
                    <Icon size={13} />
                    {item.label}
                  </button>
                );
              })}
              <span className="flex-1" />
              <span className="hidden items-center gap-1.5 text-[11.5px] text-zinc-500 sm:inline-flex">
                <ShieldCheck size={13} />
                Plan validé avant toute modification
              </span>
              <button
                type="button"
                className="btn-primary !h-10 !w-10 !p-0"
                aria-label="Lancer la création avec Luna"
                onClick={() => submit()}
              >
                <ArrowUp size={18} />
              </button>
            </div>
          </div>
        </div>

        <div className="mx-auto mt-5 flex max-w-[820px] flex-wrap items-center justify-center gap-2">
          {suggestions.map((item) => (
            <button
              key={item.label}
              type="button"
              className="suggest-chip"
              onClick={() => {
                setDraft(item.prompt);
                submit(item.prompt);
              }}
            >
              <Sparkles size={12} className="text-violet-300" />
              {item.label}
            </button>
          ))}
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[12.5px] text-zinc-500">
          <span className="inline-flex items-center gap-1.5">
            <Check size={14} className="text-emerald-400" /> Gratuit pendant la bêta
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Check size={14} className="text-emerald-400" /> Sans carte bancaire
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Check size={14} className="text-emerald-400" /> Plugin Studio inclus
          </span>
        </div>

        <div className="mt-4 flex justify-center">
          <a
            href={DESKTOP_DOWNLOAD_URL}
            target="_blank"
            rel="noreferrer noopener"
            className="glass inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[12px] text-zinc-300 transition hover:border-violet-400/40 hover:text-white"
          >
            <Download size={13} className="text-violet-300" />
            Télécharger Luna Desktop pour Windows (.exe)
            <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-violet-200">
              Chat Luna + MCP Studio
            </span>
          </a>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Bandeau de chiffres                                                 */
/* ------------------------------------------------------------------ */

const STATS = [
  ["6", "assistants spécialisés dans un seul espace"],
  ["16:9 · 1:1", "formats natifs pour miniatures et items UGC"],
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
  const user = useLunaStore((s) => s.user);
  const open = useLunaStore((s) => s.setAuthDialogOpen);
  const setView = useLunaStore((s) => s.setView);
  const { start } = useStartLuna();
  const [draft, setDraft] = useState("");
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

  const initial = () => {
    if (user) setView("mission");
    else open(true);
  };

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
            eyebrow="Démo interactive"
            title={
              <>
                Un vrai studio, pas une
                <br className="hidden sm:block" /> simple fenêtre de chat.
              </>
            }
            lead="L’Agent Luna lit l’arborescence de ton jeu, propose un plan, écrit les scripts dans l’explorateur et affiche la console. Explore la démo ci-dessous sans créer de compte."
          />
          <div className="flex flex-wrap gap-2">
            <button className="btn-outline" onClick={() => start("mission", "")}>
              <Bot size={15} />
              Essayer l’Agent Luna
            </button>
            <button className="btn-ghost" onClick={() => start("ugc", "")}>
              Générer un item UGC <ArrowRight size={14} />
            </button>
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
                  <button className="desk-action" onClick={initial}>
                    {user ? "Ouvrir Luna" : "Connexion"} <ArrowUpRight size={15} />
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
                  <form
                    className="sample-prompt"
                    onSubmit={(e) => {
                      e.preventDefault();
                      start("mission", draft);
                    }}
                  >
                    <textarea
                      aria-label="Ta première demande"
                      placeholder="Décris ton projet Roblox…"
                      maxLength={4000}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (
                          e.key === "Enter" &&
                          !e.shiftKey &&
                          !e.nativeEvent.isComposing
                        ) {
                          e.preventDefault();
                          start("mission", draft);
                        }
                      }}
                    />
                    <div>
                      <span>Connexion pour envoyer</span>
                      <button aria-label="Commencer avec Luna">
                        <ArrowUp size={17} />
                      </button>
                    </div>
                  </form>
                </>
              }
              status={
                <>
                  <span>
                    <SquareTerminal size={13} />
                    Projet de démonstration
                  </span>
                  <span className="desk-spacer" />
                  <Link to="/privacy">Confidentialité</Link>
                  <Link to="/terms">Conditions</Link>
                </>
              }
            />
          </div>
        </div>

        <p className="mt-4 text-center text-[12px] text-zinc-500">
          Démo locale : aucune connexion à Roblox Studio n’est effectuée. Le
          projet Neon Drift et sa console sont simulés.
        </p>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Fonctionnalités (bento)                                             */
/* ------------------------------------------------------------------ */

function FeaturesSection() {
  const { start } = useStartLuna();
  return (
    <section id="fonctionnalites" className="relative py-16 sm:py-24">
      <div className="site-hero-glow opacity-40" aria-hidden="true" />
      <div className="site-shell relative z-10">
        <SectionHeading
          eyebrow="Tout-en-un"
          title={
            <>
              Du concept au jeu publié,
              <br className="hidden sm:block" /> sans changer d’outil.
            </>
          }
          lead="Six briques pensées pour les créateurs Roblox : le code, les visuels, le plugin Studio et l’export, réunis dans un même espace de travail."
        />

        <div className="mt-12 grid gap-4 lg:grid-cols-3">
          {/* UGC */}
          <article className="feature-card p-6 sm:p-8 lg:col-span-2">
            <div className="grid gap-8 lg:grid-cols-[1.05fr_1fr] lg:items-center">
              <div>
                <span className="feature-icon">
                  <Package size={18} />
                </span>
                <h3 className="mt-5 text-[22px] font-semibold tracking-[-0.03em] text-white sm:text-[26px]">
                  Items UGC &amp; meshes
                </h3>
                <p className="mt-3 max-w-md text-[14px] leading-relaxed text-zinc-400">
                  Décris un accessoire, un chapeau, une épée ou une créature :
                  Luna imagine un concept 3D cohérent sur fond studio, prêt à
                  servir de référence pour ton mesh ou ta fiche UGC.
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  <button
                    className="btn-primary !h-9 !px-4 !text-[12.5px]"
                    onClick={() =>
                      start(
                        "ugc",
                        "Ailes de cristal translucides bleu cyan et violet avec un halo irisé",
                      )
                    }
                  >
                    <Wand2 size={14} /> Générer un item UGC
                  </button>
                  <span className="mode-chip !h-9">
                    <Layers size={13} /> 1:1 · 4 styles
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {(["wings", "hoodie", "halo", "dragon"] as const).map((v, i) => (
                  <div
                    key={v}
                    className="gallery-card aspect-square overflow-hidden rounded-2xl"
                    style={{ transform: `translateY(${i % 2 ? 14 : 0}px)` }}
                  >
                    <UgcArt variant={v} />
                  </div>
                ))}
              </div>
            </div>
          </article>

          {/* Miniatures */}
          <article className="feature-card flex flex-col p-6 sm:p-7">
            <span className="feature-icon">
              <ImageIcon size={18} />
            </span>
            <h3 className="mt-5 text-[20px] font-semibold tracking-[-0.03em] text-white">
              Miniatures de jeux
            </h3>
            <p className="mt-3 text-[13.5px] leading-relaxed text-zinc-400">
              Des vignettes 16:9 façon gros catalogue Roblox : composition
              dynamique, couleurs lisibles et sujet mis en avant en quelques
              secondes.
            </p>
            <div className="gallery-card mt-5 aspect-video overflow-hidden rounded-xl">
              <ThumbArt variant="lava" />
            </div>
            <button
              className="btn-outline mt-5 w-full !h-9 !text-[12.5px]"
              onClick={() =>
                start(
                  "thumbnail",
                  "Obby volcanique : un avatar saute par-dessus la lave avec un coffre au trésor",
                )
              }
            >
              <ImageIcon size={14} /> Générer une miniature
            </button>
          </article>

          {/* Agent Luna */}
          <article className="feature-card p-6 sm:p-7">
            <span className="feature-icon">
              <BrainCircuit size={18} />
            </span>
            <h3 className="mt-5 text-[20px] font-semibold tracking-[-0.03em] text-white">
              Agent Luna + plan d’action
            </h3>
            <p className="mt-3 text-[13.5px] leading-relaxed text-zinc-400">
              Un vrai partenaire de dev : il lit ton projet, raisonne, propose
              un plan clair et n’écrit rien tant que tu ne l’as pas accepté.
            </p>
            <div className="mt-5 space-y-2 rounded-xl border border-white/8 bg-black/30 p-3 text-[12px]">
              {[
                ["Lire l’arborescence", true],
                ["Créer DriftService", true],
                ["Ajouter DriftHUD", false],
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
            <button
              className="btn-ghost mt-4 -ml-2 !h-8 !text-[12.5px] !text-violet-300"
              onClick={() => start("mission", "")}
            >
              Ouvrir la conversation <ArrowRight size={14} />
            </button>
          </article>

          {/* Plugin Studio */}
          <article className="feature-card p-6 sm:p-7">
            <span className="feature-icon">
              <Plug size={18} />
            </span>
            <h3 className="mt-5 text-[20px] font-semibold tracking-[-0.03em] text-white">
              Plugin Roblox Studio officiel
            </h3>
            <p className="mt-3 text-[13.5px] leading-relaxed text-zinc-400">
              Jumelage par code, puis Luna travaille dans ton Studio ouvert :
              hiérarchie, insertion de scripts, multi-édition avec un seul Undo
              et lecture de la console.
            </p>
            <div className="mt-5 flex items-center gap-3 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.06] px-3.5 py-3">
              <span className="pulse-dot" />
              <div className="flex-1">
                <small className="block text-[10.5px] uppercase tracking-widest text-emerald-300/80">
                  Code de jumelage
                </small>
                <strong className="font-mono text-[15px] tracking-[0.18em] text-white">
                  LUNA-7F3K
                </strong>
              </div>
              <ShieldCheck size={18} className="text-emerald-400" />
            </div>
            <a
              href="/api/public/plugin"
              className="btn-ghost mt-4 -ml-2 !h-8 !text-[12.5px] !text-violet-300"
              download
            >
              Télécharger le plugin <Download size={14} />
            </a>
            <a
              href={DESKTOP_DOWNLOAD_URL}
              target="_blank"
              rel="noreferrer noopener"
              className="btn-ghost mt-1 -ml-2 !h-8 !text-[12.5px] !text-violet-300"
              title="Luna Desktop — chat Luna complet dans une app Windows avec pont MCP local vers Roblox Studio"
            >
              Luna Desktop (Windows .exe) <Download size={14} />
            </a>
          </article>

          {/* Export rbxlx */}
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
              Tu ouvres le fichier et tu joues.
            </p>
            <div className="mt-5 flex items-center gap-3 rounded-xl border border-white/8 bg-black/30 px-3.5 py-3 font-mono text-[12px]">
              <FileArchive size={17} className="text-violet-300" />
              <span className="flex-1 text-zinc-200">neon-drift.rbxlx</span>
              <span className="rounded-full bg-emerald-400/10 px-2 py-0.5 text-[10.5px] text-emerald-300">
                validé
              </span>
            </div>
            <button
              className="btn-ghost mt-4 -ml-2 !h-8 !text-[12.5px] !text-violet-300"
              onClick={() =>
                start(
                  "mission",
                  "Crée un petit jeu d'aventure complet avec GUI, VFX et SFX, puis exporte-le en .rbxlx",
                )
              }
            >
              Générer un jeu exportable <ArrowRight size={14} />
            </button>
          </article>

          {/* Apprentissage & outils */}
          <article className="feature-card p-6 sm:p-7">
            <span className="feature-icon">
              <BrainCircuit size={18} />
            </span>
            <h3 className="mt-5 text-[20px] font-semibold tracking-[-0.03em] text-white">
              Apprentissage, Thinking &amp; outils dev
            </h3>
            <p className="mt-3 text-[13.5px] leading-relaxed text-zinc-400">
              Atelier Luau pour générer un script propre, Clinique du code pour
              corriger une erreur Output, mode Thinking et consignes apprises
              pour pousser Luna au maximum.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {["Atelier Luau", "Clinique", "Thinking", "Luna Learning"].map((tag) => (
                <span key={tag} className="mode-chip !h-8">
                  <Code2 size={12} /> {tag}
                </span>
              ))}
            </div>
          </article>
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
  prompt: string;
}> = [
  {
    variant: "lava",
    title: "Lava Leap",
    kind: "Obby",
    prompt:
      "Obby volcanique : un avatar saute par-dessus la lave avec un coffre au trésor",
  },
  {
    variant: "pets",
    title: "Pet Haven",
    kind: "Simulateur",
    prompt:
      "Simulateur d'animaux mignons : un œuf géant magique s'ouvre dans des rayons lumineux",
  },
  {
    variant: "tycoon",
    title: "Neon Tycoon",
    kind: "Tycoon",
    prompt:
      "Tycoon cyberpunk néon : des bâtiments violets et cyan sous une lune géante",
  },
];

const UGC_SHOWCASE: Array<{
  variant: "wings" | "hoodie" | "halo" | "dragon";
  title: string;
  tag: string;
  prompt: string;
}> = [
  {
    variant: "wings",
    title: "Ailes de cristal",
    tag: "Dos · Épique",
    prompt:
      "Ailes de cristal translucides bleu cyan et violet avec un halo irisé",
  },
  {
    variant: "hoodie",
    title: "Hoodie Neon",
    tag: "Vêtement · Rare",
    prompt:
      "Hoodie cyberpunk sombre avec bandes néon violettes et capuche lumineuse",
  },
  {
    variant: "halo",
    title: "Couronne solaire",
    tag: "Tête · Légendaire",
    prompt:
      "Couronne de cristal dorée avec pointes lumineuses et joyaux cyan",
  },
  {
    variant: "dragon",
    title: "Bébé dragon",
    tag: "Compagnon · Épique",
    prompt:
      "Bébé dragon violet mignon aux ailes cyan et aux cornes dorées",
  },
];

function CreationsShowcase() {
  const { start } = useStartLuna();
  return (
    <section id="creations" className="relative py-16 sm:py-24">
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
            lead="Miniatures de jeux et concepts d’items UGC générés à la demande. Choisis une inspiration, ajuste le prompt et télécharge ton image."
          />
          <button className="btn-primary" onClick={() => start("thumbnail", "")}>
            <Wand2 size={15} />
            Ouvrir le studio visuel
          </button>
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
              <button
                key={item.variant}
                type="button"
                className="gallery-card aspect-video text-left"
                onClick={() => start("thumbnail", item.prompt)}
              >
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
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition-colors group-hover:bg-violet-500">
                    <ArrowUpRight size={15} />
                  </span>
                </span>
              </button>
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
              <button
                key={item.variant}
                type="button"
                className="gallery-card aspect-square text-left"
                onClick={() => start("ugc", item.prompt)}
              >
                <UgcArt variant={item.variant} />
                <span className="gallery-overlay block text-left">
                  <small className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-cyan-300">
                    {item.tag}
                  </small>
                  <strong className="mt-0.5 block text-[13.5px] font-semibold text-white">
                    {item.title}
                  </strong>
                </span>
              </button>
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
    icon: Sparkles,
    title: "Décris ton idée",
    text: "Un script, un jeu complet, une miniature ou un item UGC : écris simplement ce que tu veux obtenir, en français.",
  },
  {
    icon: ClipboardList,
    title: "Luna planifie",
    text: "L’agent inspecte ton projet Studio, propose un plan d’action détaillé et attend ton accord avant d’écrire.",
  },
  {
    icon: Plug,
    title: "Luna construit dans Studio",
    text: "Le plugin officiel insère les scripts, met à jour l’interface et vérifie la console. Un seul Undo pour tout annuler.",
  },
  {
    icon: FileArchive,
    title: "Exporte, publie, partage",
    text: "Télécharge ton place .rbxlx ou tes visuels, itère avec Luna et publie ton expérience Roblox.",
  },
];

function HowItWorks() {
  return (
    <section className="relative border-y border-white/8 bg-white/[0.015] py-16 sm:py-24">
      <div className="site-shell">
        <SectionHeading
          eyebrow="Comment ça marche"
          title="Quatre étapes, zéro friction."
          lead="Pas de configuration complexe ni de jargon : tu parles à Luna, Luna s’occupe du reste dans ton Studio."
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

function Testimonials() {
  return (
    <section className="relative py-16 sm:py-24">
      <div className="site-shell">
        <SectionHeading
          eyebrow="Ils créent avec Luna"
          title="Des créateurs, pas des démos."
          lead="Obbys, simulateurs, tycoons, boutiques UGC : Luna accompagne les projets de toutes tailles."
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
/* Tarifs                                                              */
/* ------------------------------------------------------------------ */

const PLANS = [
  {
    name: "Gratuit",
    price: "0 €",
    period: "pour toujours",
    note: "Pour découvrir Luna et construire tes premiers jeux.",
    featured: false,
    cta: "Commencer gratuitement",
    soon: false,
    features: [
      "Agent Luna + plans d’action",
      "Atelier Luau & Clinique du code",
      "Plugin Roblox Studio officiel",
      "Export .rbxlx complet",
      "Créations visuelles à essayer",
    ],
  },
  {
    name: "Créateur",
    price: "19 €",
    period: "par mois",
    note: "Pour les créateurs qui publient régulièrement.",
    featured: true,
    cta: "Bientôt disponible",
    soon: true,
    features: [
      "Tout le plan Gratuit",
      "Générations visuelles étendues",
      "File d’attente prioritaire",
      "Historique et exports illimités",
      "Accès anticipé aux nouveaux assistants",
    ],
  },
  {
    name: "Studio",
    price: "49 €",
    period: "par mois",
    note: "Pour les équipes et studios Roblox.",
    featured: false,
    cta: "Bientôt disponible",
    soon: true,
    features: [
      "Tout le plan Créateur",
      "Sièges multiples pour l’équipe",
      "Quotas et styles personnalisés",
      "Support prioritaire",
    ],
  },
];

function Pricing() {
  const { start } = useStartLuna();
  return (
    <section id="tarifs" className="relative py-16 sm:py-24">
      <div className="site-shell">
        <SectionHeading
          eyebrow="Tarifs"
          title="Gratuit pour créer. Simple pour évoluer."
          lead="La bêta est entièrement gratuite, sans carte bancaire. Les offres payantes arriveront avec des quotas visuels étendus et des fonctionnalités d’équipe."
          center
        />
        <div className="mx-auto mt-12 grid max-w-5xl gap-4 lg:grid-cols-3">
          {PLANS.map((plan) => (
            <div
              key={plan.name}
              className="price-card"
              data-featured={plan.featured}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-semibold uppercase tracking-[0.14em] text-zinc-300">
                  {plan.name}
                </h3>
                {plan.featured && (
                  <span className="rounded-full border border-violet-400/40 bg-violet-500/15 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wider text-violet-200">
                    Recommandé
                  </span>
                )}
              </div>
              <div className="mt-5 flex items-end gap-2">
                <strong className="text-[40px] font-semibold leading-none tracking-[-0.05em] text-white">
                  {plan.price}
                </strong>
                <span className="pb-1 text-[12.5px] text-zinc-500">{plan.period}</span>
              </div>
              <p className="mt-3 text-[13px] leading-relaxed text-zinc-400">{plan.note}</p>
              <ul className="mt-6 flex-1 space-y-2.5">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2.5 text-[13px] text-zinc-300">
                    <Check size={15} className="mt-0.5 shrink-0 text-violet-300" />
                    {feature}
                  </li>
                ))}
              </ul>
              <button
                className={
                  plan.featured
                    ? "btn-primary mt-7 w-full"
                    : "btn-outline mt-7 w-full"
                }
                disabled={plan.soon}
                onClick={() => start("mission", "")}
              >
                {plan.soon ? (
                  <>
                    <Sparkles size={14} /> {plan.cta}
                  </>
                ) : (
                  <>
                    {plan.cta} <ArrowRight size={14} />
                  </>
                )}
              </button>
            </div>
          ))}
        </div>
        <p className="mt-6 text-center text-[12px] text-zinc-500">
          Les tarifs affichés sont indicatifs pour préparer le lancement. La bêta
          reste gratuite et aucune somme ne sera débitée sans ton accord.
        </p>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* FAQ                                                                 */
/* ------------------------------------------------------------------ */

function FaqSection() {
  return (
    <section id="faq" className="relative py-16 sm:py-24">
      <div className="site-shell grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
        <div>
          <span className="site-eyebrow">FAQ</span>
          <h2 className="site-h2 mt-4">Questions fréquentes.</h2>
          <p className="site-lead">
            Tout ce qu’il faut savoir sur Luna AI, le plugin Roblox Studio et
            les créations visuelles. Une autre question ?{" "}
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
  const { start } = useStartLuna();
  return (
    <section className="pb-20 pt-4 sm:pb-28">
      <div className="site-shell">
        <div className="cta-panel">
          <div className="site-hero-glow !absolute opacity-60" aria-hidden="true" />
          <div className="relative z-10 mx-auto max-w-2xl">
            <LunaMark className="mx-auto size-12" />
            <h2 className="mt-5 text-balance text-[clamp(28px,4.4vw,46px)] font-semibold leading-[1.04] tracking-[-0.05em] text-white">
              Ta prochaine idée Roblox mérite
              <span className="aurora-text"> mieux qu’un nouveau fichier vide.</span>
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-[14.5px] leading-relaxed text-zinc-400">
              Rejoins la bêta gratuite et lance ta première création avec Luna
              en moins d’une minute.
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <button
                className="btn-primary !h-11 !px-6 !text-[14px]"
                onClick={() => start("mission", "")}
              >
                <Sparkles size={16} /> Essayer Luna gratuitement
              </button>
              <button
                className="btn-outline !h-11 !px-5"
                onClick={() => start("thumbnail", "")}
              >
                <ImageIcon size={15} /> Générer une miniature
              </button>
            </div>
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
        <CreationsShowcase />
        <HowItWorks />
        <Testimonials />
        <Pricing />
        <FaqSection />
        <FinalCta />
      </main>
      <SiteFooter />
    </div>
  );
}

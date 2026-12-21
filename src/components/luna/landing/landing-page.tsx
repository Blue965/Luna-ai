import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowUp,
  ArrowUpRight,
  Box,
  Check,
  ChevronRight,
  CircleDashed,
  ClipboardList,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  SquareTerminal,
} from "lucide-react";
import { LunaLogo, LunaMark } from "../logo";
import { StudioDesk } from "../studio-desk";
import { useLunaStore } from "@/hooks/use-luna-store";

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

export function LandingPage() {
  const open = useLunaStore((s) => s.setAuthDialogOpen);
  const [draft, setDraft] = useState("");
  const [done, setDone] = useState(4);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      setDone(done + 1);
      if (done === steps.length - 1) setPlaying(false);
    }, 1600);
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
  const start = () => {
    useLunaStore.getState().setMissionSeed(draft.trim() || null);
    open(true);
  };
  const completed = done === steps.length;
  const toggle = () => {
    if (completed) setDone(0);
    setPlaying(!playing);
  };
  return (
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
              playing ? "Pause" : completed ? "Rejouer la mission" : "Reprendre"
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
            {playing ? "Pause" : completed ? "Rejouer la mission" : "Reprendre"}
          </button>
          <button className="desk-action" onClick={() => open(true)}>
            Connexion <ArrowUpRight size={15} />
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
              Ajoute un système de drift à ma voiture avec un compteur de points
              à l’écran.
            </div>
            <h2>
              <LunaMark className="size-5" />
              Luna AI
            </h2>
            <p>
              Je vais utiliser la vitesse latérale de la voiture pour calculer
              les points et mettre à jour le compteur en temps réel.
            </p>
            <section className="sample-plan">
              <h3>
                <ClipboardList size={15} />
                Plan d’action <span className="desk-spacer" />
                <small>{done} / 4</small>
              </h3>
              <progress value={done} max={4} />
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
                Le compteur est prêt. Tu peux lire <strong>DriftService</strong>{" "}
                et <strong>ScoreDisplay</strong> dans l’explorateur.
              </p>
            )}
          </div>
          <form
            className="sample-prompt"
            onSubmit={(e) => {
              e.preventDefault();
              start();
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
                  start();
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
  );
}

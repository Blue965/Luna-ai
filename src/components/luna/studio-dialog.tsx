/**
 * StudioDialog — connexion de Luna Desktop au pont MCP local (Studio + Blender).
 *
 * Affiche l'état de la connexion, le code de jumelage utilisé automatiquement
 * par Luna Desktop et les étapes pour activer les ponts MCP Studio et Blender.
 */
import { useState } from "react";
import { Check, Copy, Download, MonitorPlay, RefreshCw, RotateCcw, Unplug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DESKTOP_DOWNLOAD_URL } from "@/lib/desktop-download";
import { cn } from "@/lib/utils";
import type { StudioConnectionStatus } from "@/lib/types";

export interface StudioDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: StudioConnectionStatus | null;
  loading: boolean;
  onRefresh: () => void;
  onRegenerate: () => void;
  onDisconnect: () => void;
}

const STEPS: Array<{ title: string; text: string }> = [
  {
    title: "Ouvre Luna Desktop",
    text: "Télécharge Luna Desktop (Windows) et connecte-toi à ton compte Luna. Le pont MCP démarre tout seul dans l’app.",
  },
  {
    title: "Connecte Roblox Studio",
    text: "Lance le serveur MCP de Studio, puis laisse l’app rejoindre ton Studio ouvert. Le code de jumelage ci-dessous est utilisé automatiquement.",
  },
  {
    title: "Connecte Blender (optionnel)",
    text: "Exécute « uvx blender-mcp » et active l’add-on Blender MCP sur le port 9876 : Luna peut alors piloter Blender depuis le même chat.",
  },
  {
    title: "C’est connecté !",
    text: "Le voyant passe au vert et Luna peut lire ton projet, proposer un plan et appliquer les modifications après ton accord.",
  },
];

export function StudioDialog({
  open,
  onOpenChange,
  status,
  loading,
  onRefresh,
  onRegenerate,
  onDisconnect,
}: StudioDialogProps) {
  const [copied, setCopied] = useState(false);

  const copyCode = async () => {
    if (!status?.pairingCode) return;
    try {
      await navigator.clipboard.writeText(status.pairingCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard refusé : le code reste affiché et sélectionnable.
    }
  };

  const connected = status?.connected ?? false;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] max-w-lg overflow-y-auto border-zinc-800 bg-zinc-950 scrollbar-thin">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg text-zinc-50">
            <MonitorPlay className="h-5 w-5 text-violet-400" aria-hidden="true" />
            Luna Desktop &amp; ponts MCP
          </DialogTitle>
          <DialogDescription className="text-[13px] text-zinc-400">
            Roblox Studio et Blender pilotés depuis Luna Desktop : scripts, multi-édition, console, playtests et scène 3D.
          </DialogDescription>
        </DialogHeader>

        {/* Voyant de connexion */}
        <div className="flex items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-925 px-4 py-3">
          <span className="relative flex h-2.5 w-2.5">
            {connected ? (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            ) : null}
            <span
              className={cn(
                "relative inline-flex h-2.5 w-2.5 rounded-full",
                connected ? "bg-emerald-400" : "bg-zinc-600"
              )}
            />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-zinc-200">
              {connected ? "Studio connecté" : "Studio non connecté"}
            </p>
            <p className="truncate text-[12px] text-zinc-500">
              {status?.placeName
                ? `Lieu ouvert : ${status.placeName}${status.placeId ? ` (placeId ${status.placeId})` : ""}`
                : loading
                  ? "Vérification…"
                  : "Ouvre Luna Desktop pour connecter ton Studio."}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onRefresh}
            disabled={loading}
            className="h-8 w-8 text-zinc-400 hover:text-zinc-200"
            aria-label="Rafraîchir l'état de connexion"
          >
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          </Button>
        </div>

        {/* Code de jumelage */}
        <div className="rounded-lg border border-violet-500/30 bg-violet-500/[0.06] px-4 py-3">
          <p className="text-[12px] font-semibold text-violet-300">Code de jumelage</p>
          <div className="mt-1.5 flex items-center gap-2">
            <code className="flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xl tracking-[0.3em] text-zinc-100 select-all">
              {status?.pairingCode ?? "······"}
            </code>
            <Button
              variant="outline"
              size="icon"
              onClick={copyCode}
              disabled={!status?.pairingCode}
              className="h-9 w-9 border-zinc-700 text-zinc-300 hover:bg-zinc-800"
              aria-label="Copier le code de jumelage"
            >
              {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
            </Button>
          </div>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-zinc-500">
            Ce code est personnel : il autorise Luna Desktop à piloter les commandes Studio et Blender de TON compte.
            Régénère-le si tu l&apos;as partagé.
          </p>
        </div>

        {/* Étapes d'installation */}
        <ol className="space-y-2.5">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900 font-mono text-[11px] text-zinc-300">
                {index + 1}
              </span>
              <div>
                <p className="text-[13px] font-medium text-zinc-200">{step.title}</p>
                <p className="text-[12.5px] leading-relaxed text-zinc-500">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>

        {/* Actions */}
        <p className="text-xs text-muted-foreground">
          L’exécution de code dans Studio ou Blender demande toujours un plan accepté ; le code libre est relu avant d’être exécuté.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild className="h-9 flex-1 gap-2 bg-violet-600 text-white hover:bg-violet-500">
            <a
              href={DESKTOP_DOWNLOAD_URL}
              target="_blank"
              rel="noreferrer noopener"
              aria-label="Télécharger Luna Desktop pour Windows"
            >
              <Download className="h-4 w-4" />
              Télécharger Luna Desktop
            </a>
          </Button>
          <Button
            variant="outline"
            onClick={onRegenerate}
            disabled={loading}
            className="h-9 gap-2 border-zinc-700 text-zinc-300 hover:bg-zinc-800"
            aria-label="Régénérer le code de jumelage"
          >
            <RotateCcw className="h-4 w-4" />
            Nouveau code
          </Button>
          <Button
            variant="outline"
            onClick={onDisconnect}
            disabled={loading}
            className="h-9 gap-2 border-zinc-700 text-zinc-300 hover:bg-zinc-800"
            aria-label="Déconnecter le pont"
          >
            <Unplug className="h-4 w-4" />
            Déconnecter
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

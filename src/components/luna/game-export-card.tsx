import { useState } from "react";
import { Box, Download, FileBox, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import type { GameExportView } from "@/lib/types";

export function GameExportCard({ game }: { game: GameExportView }) {
  const [downloading, setDownloading] = useState(false);

  const download = async () => {
    setDownloading(true);
    try {
      const response = await apiFetch(`/api/ai/mission/export?exportId=${encodeURIComponent(game.id)}`);
      if (!response.ok) {
        const data = await response.json() as { error?: string };
        throw new Error(data.error ?? "Téléchargement impossible.");
      }
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = game.fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success(`${game.fileName} téléchargé. Ouvre-le dans Roblox Studio.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Téléchargement impossible.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="mt-3 rounded-lg border border-primary/30 bg-primary/5 p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/10">
          <FileBox className="h-5 w-5 text-primary" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="break-words font-semibold text-foreground">{game.title}</p>
          <p className="mt-0.5 break-all text-[12px] text-muted-foreground">{game.fileName}</p>
          <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
            <span>{game.scriptCount} scripts</span>
            <span aria-hidden="true">·</span>
            <span>{game.partCount} éléments de scène</span>
          </div>
        </div>
      </div>
      <Button onClick={() => void download()} disabled={downloading} className="mt-3 min-h-9 w-full gap-2 whitespace-normal">
        {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
        Télécharger le jeu .rbxlx
      </Button>
      <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
        <Box className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
        Ouvre le fichier dans Roblox Studio, fais un playtest puis sauvegarde ton lieu.
      </p>
    </div>
  );
}

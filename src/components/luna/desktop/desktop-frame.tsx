import { useEffect, useState, type ReactNode } from "react";
import { Copy, Minus, Square, X } from "lucide-react";
import { LunaMark } from "@/components/luna/logo";
import { toast } from "sonner";

interface NativeWindow {
  setDecorations(enabled: boolean): Promise<void>;
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  isMaximized(): Promise<boolean>;
  close(): Promise<void>;
}

function currentWindow() {
  const host = window as Window & {
    __TAURI__?: { window?: { getCurrentWindow(): NativeWindow } };
  };
  return host.__TAURI__?.window?.getCurrentWindow();
}

export function DesktopFrame({ children, project }: { children: ReactNode; project: string }) {
  const [win, setWin] = useState<NativeWindow>();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.lunaProject = project;
    return () => { delete document.documentElement.dataset.lunaProject; };
  }, [project]);

  useEffect(() => {
    const native = currentWindow();
    if (!native) return;
    let active = true;
    const sync = () => {
      void native.isMaximized().then((value) => {
        if (active) setMaximized(value);
      }).catch(() => {});
    };
    // Older launchers retain their system title bar when this permission is absent.
    void native.setDecorations(false).then(() => {
      if (active) { setWin(native); sync(); }
    }).catch(() => {});
    window.addEventListener("resize", sync);
    return () => {
      active = false;
      window.removeEventListener("resize", sync);
      void native.setDecorations(true).catch(() => {});
    };
  }, []);

  const reportFailure = () => toast.error("La commande de fenêtre a échoué.");
  return (
    <div className={win ? "dt-framed" : undefined}>
      {win && (
        <header className="dt-titlebar" aria-label="Fenêtre Luna Desktop">
          <div className="dt-title-drag" data-tauri-drag-region>
            <span className="dt-title-brand"><LunaMark className="size-5" /> Luna Desktop</span>
            <span className="dt-title-project">{project || "Roblox Studio"}</span>
          </div>
          <button aria-label="Réduire" title="Réduire" onClick={() => void win.minimize().catch(reportFailure)}><Minus size={15} /></button>
          <button aria-label={maximized ? "Restaurer" : "Agrandir"} title={maximized ? "Restaurer" : "Agrandir"}
            onClick={() => void win.toggleMaximize().catch(reportFailure)}>
            {maximized ? <Copy size={13} /> : <Square size={13} />}
          </button>
          <button className="dt-window-close" aria-label="Fermer Luna" title="Fermer Luna" onClick={() => void win.close().catch(reportFailure)}><X size={16} /></button>
        </header>
      )}
      {children}
    </div>
  );
}

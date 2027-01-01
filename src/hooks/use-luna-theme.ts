/**
 * Hooks React pour le thème d'apparence de Luna Desktop.
 */
import { useCallback, useEffect, useState } from "react";
import {
  applyLunaTheme,
  clearLunaTheme,
  getStoredLunaTheme,
  LUNA_THEME_EVENT,
  setStoredLunaTheme,
} from "@/lib/luna-themes";

/** Sélection courante, synchronisée entre les composants de la fenêtre. */
export function useLunaThemeSelection() {
  const [themeId, setThemeId] = useState<string>(() => getStoredLunaTheme());

  useEffect(() => {
    const sync = () => setThemeId(getStoredLunaTheme());
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith("luna.")) sync();
    };
    window.addEventListener(LUNA_THEME_EVENT, sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(LUNA_THEME_EVENT, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const selectTheme = useCallback((id: string) => {
    setThemeId(setStoredLunaTheme(id));
  }, []);

  return { themeId, selectTheme };
}

/** Applique le thème à la racine du document tant que Luna Desktop est ouvert. */
export function useDesktopThemeRoot(): void {
  const [themeId, setThemeId] = useState<string>(() => getStoredLunaTheme());

  useEffect(() => {
    const sync = () => setThemeId(getStoredLunaTheme());
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith("luna.")) sync();
    };
    window.addEventListener(LUNA_THEME_EVENT, sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(LUNA_THEME_EVENT, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  useEffect(() => {
    applyLunaTheme(themeId);
    return () => clearLunaTheme();
  }, [themeId]);
}

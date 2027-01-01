import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DesktopAppearanceCard } from "@/components/luna/desktop-appearance-card";
import {
  applyLunaTheme,
  clearLunaTheme,
  DEFAULT_LUNA_THEME,
  getStoredLunaTheme,
  LUNA_THEME_EVENT,
  LUNA_THEME_STORAGE_KEY,
  LUNA_THEMES,
  setStoredLunaTheme,
} from "@/lib/luna-themes";

beforeEach(() => {
  window.localStorage.clear();
  clearLunaTheme();
});

afterEach(() => {
  cleanup();
  clearLunaTheme();
  window.localStorage.clear();
});

describe("thèmes de Luna Desktop", () => {
  it("propose au moins cinq thèmes aux identifiants uniques", () => {
    expect(LUNA_THEMES.length).toBeGreaterThanOrEqual(5);
    const ids = LUNA_THEMES.map((theme) => theme.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const theme of LUNA_THEMES) {
      expect(theme.label.length).toBeGreaterThan(0);
      expect(theme.accent).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it("revient au thème Nocturne si aucune valeur valide n'est enregistrée", () => {
    expect(getStoredLunaTheme()).toBe(DEFAULT_LUNA_THEME);
    window.localStorage.setItem(LUNA_THEME_STORAGE_KEY, "inexistant");
    expect(getStoredLunaTheme()).toBe(DEFAULT_LUNA_THEME);
    window.localStorage.setItem(LUNA_THEME_STORAGE_KEY, "ocean");
    expect(getStoredLunaTheme()).toBe("ocean");
  });

  it("applique les variables du thème et les retire à la fermeture", () => {
    const events: string[] = [];
    const listener = (event: Event) => events.push((event as CustomEvent<string>).detail);
    window.addEventListener(LUNA_THEME_EVENT, listener);
    setStoredLunaTheme("neon");
    window.removeEventListener(LUNA_THEME_EVENT, listener);

    const root = document.documentElement;
    expect(events).toEqual(["neon"]);
    expect(root.dataset.lunaTheme).toBe("neon");
    expect(window.localStorage.getItem(LUNA_THEME_STORAGE_KEY)).toBe("neon");
    expect(root.style.getPropertyValue("--luna-bg")).toBe("#020b0b");
    expect(root.style.getPropertyValue("--luna-accent")).toBe("#00d9a6");
    expect(root.style.getPropertyValue("--color-zinc-900")).not.toBe("");

    clearLunaTheme();
    expect(root.dataset.lunaTheme).toBeUndefined();
    expect(root.style.getPropertyValue("--luna-bg")).toBe("");
  });

  it("permet de choisir un thème depuis les paramètres", () => {
    render(<DesktopAppearanceCard />);
    const ocean = screen.getByRole("radio", { name: /Océan/i });
    expect(ocean).toHaveAttribute("aria-checked", "false");
    fireEvent.click(ocean);
    expect(ocean).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement.dataset.lunaTheme).toBe("ocean");
    expect(window.localStorage.getItem(LUNA_THEME_STORAGE_KEY)).toBe("ocean");
  });

  it("applique un thème direct sans casser les thèmes inconnus", () => {
    applyLunaTheme("inconnu");
    expect(document.documentElement.dataset.lunaTheme).toBe(DEFAULT_LUNA_THEME);
  });
});

/**
 * Apparence de Luna Desktop — choix du thème de couleur local.
 */
import { Check, Palette } from "lucide-react";
import { useLunaThemeSelection } from "@/hooks/use-luna-theme";
import { LUNA_THEMES } from "@/lib/luna-themes";
import { isLunaDesktop } from "@/lib/desktop-bridge";

export function isDesktopAppearanceContext(): boolean {
  if (isLunaDesktop()) return true;
  return typeof window !== "undefined" && window.location.pathname.startsWith("/desktop");
}

export function DesktopAppearanceCard() {
  const { themeId, selectTheme } = useLunaThemeSelection();

  return (
    <section aria-labelledby="desktop-appearance-heading" className="mt-5 rounded-xl border border-zinc-800 bg-zinc-925 p-5">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 flex-none items-center justify-center rounded-lg border border-violet-400/20 bg-violet-500/10">
          <Palette className="h-4 w-4 text-violet-300" aria-hidden="true" />
        </span>
        <div>
          <h2 id="desktop-appearance-heading" className="text-[15px] font-semibold text-zinc-100">
            Apparence de Luna Desktop
          </h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-zinc-400">
            Choisis la couleur de l&apos;interface de Luna Desktop. Ton choix est enregistré sur cet appareil.
          </p>
        </div>
      </div>

      <div className="dt-theme-grid mt-4" role="radiogroup" aria-label="Thème de couleur de Luna Desktop">
        {LUNA_THEMES.map((theme) => {
          const selected = themeId === theme.id;
          return (
            <button
              key={theme.id}
              type="button"
              role="radio"
              aria-checked={selected}
              className="dt-theme-option"
              onClick={() => selectTheme(theme.id)}
            >
              <span
                className="dt-theme-preview"
                aria-hidden="true"
                style={{
                  background: `linear-gradient(135deg, ${theme.bg} 0%, ${theme.panel} 100%)`,
                }}
              >
                <span style={{ background: theme.raised }} />
                <span
                  style={{
                    background: `linear-gradient(120deg, ${theme.accent}, ${theme.cyan})`,
                  }}
                />
                <span style={{ background: theme.accent }} />
                <span style={{ background: theme.cyan }} />
              </span>
              <strong>
                <span>{theme.label}</span>
                {selected ? (
                  <span className="dt-theme-check" aria-hidden="true">
                    <Check className="h-3 w-3" />
                  </span>
                ) : null}
              </strong>
              <small>{theme.description}</small>
            </button>
          );
        })}
      </div>
    </section>
  );
}

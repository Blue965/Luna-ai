import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ModelBrandIcon } from "@/components/luna/model-brand-icon";
import { ModelUsageBadge } from "@/components/luna/model-usage-badge";
import { ModelPickerDialog } from "@/components/luna/model-picker-dialog";
import { useLunaStore } from "@/hooks/use-luna-store";
import { BUILTIN_MODELS, type AppPublicConfig } from "@/lib/types";

beforeAll(() => {
  class ResizeObserverMock {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", ResizeObserverMock);
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    writable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  useLunaStore.setState({ config: null });
});

describe("ModelPickerDialog", () => {
  it("opens a searchable model palette grouped by AI brand", () => {
    render(
      <ModelPickerDialog
        open
        onOpenChange={vi.fn()}
        builtinModel="openai/gpt-6-astra"
        onPickBuiltin={vi.fn()}
      />,
    );

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText(/Rechercher un modèle/),
    ).toBeInTheDocument();
    expect(screen.getByText("Claude Sonnet 4.6")).toBeInTheDocument();
    expect(screen.getByText("DeepSeek Reasoner")).toBeInTheDocument();
    expect(screen.getByText("Gemini 4 Argon")).toBeInTheDocument();
    expect(screen.getByText("Grok 4")).toBeInTheDocument();
    expect(screen.getByText("Qwen 3.8 Max")).toBeInTheDocument();
  });

  it("selects a model from the palette and closes it", () => {
    const onPickBuiltin = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <ModelPickerDialog
        open
        onOpenChange={onOpenChange}
        builtinModel="openai/gpt-6-astra"
        onPickBuiltin={onPickBuiltin}
      />,
    );

    fireEvent.click(screen.getByText("Claude Sonnet 4.6"));

    expect(onPickBuiltin).toHaveBeenCalledWith(
      "requesty/anthropic/claude-sonnet-4.6",
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("renders a vector logo for each model brand in the catalog", () => {
    const brands = new Set(BUILTIN_MODELS.map((model) => model.brand));
    for (const brand of brands) {
      const { container, unmount } = render(<ModelBrandIcon brand={brand} />);
      expect(
        container.querySelector(`[data-brand="${brand}"] svg`),
      ).not.toBeNull();
      unmount();
    }
  });

  it("shows verified routes and availability from server config", () => {
    const config: AppPublicConfig = {
      robloxOAuthConfigured: false,
      aiProvider: "lovable",
      version: "test",
      unconfiguredModelPrefixes: [],
      modelAvailability: {
        "openai/gpt-6-astra": {
          mode: "exact",
          available: false,
          reason: "Aucune passerelle configurée sur le serveur pour ce modèle.",
          routes: [
            {
              provider: "lovable",
              providerLabel: "Luna Gateway",
              model: "openai/gpt-6-astra",
              configured: false,
            },
            {
              provider: "openrouter",
              providerLabel: "OpenRouter",
              model: "openai/gpt-6-astra",
              configured: false,
            },
          ],
        },
        "requesty/anthropic/claude-sonnet-4.6": {
          mode: "exact",
          available: true,
          activeProvider: "openrouter",
          activeProviderLabel: "OpenRouter",
          activeModel: "anthropic/claude-sonnet-4.6",
          routes: [
            {
              provider: "requesty",
              providerLabel: "Requesty",
              model: "anthropic/claude-sonnet-4-6",
              configured: false,
            },
            {
              provider: "openrouter",
              providerLabel: "OpenRouter",
              model: "anthropic/claude-sonnet-4.6",
              configured: true,
            },
          ],
        },
        "flm/auto:free": {
          mode: "auto",
          available: true,
          activeProvider: "flm",
          activeProviderLabel: "FLM",
          activeModel: "auto",
          routes: [
            {
              provider: "flm",
              providerLabel: "FLM",
              model: "auto",
              configured: true,
            },
          ],
        },
      },
    };
    useLunaStore.setState({ config });
    const onPickBuiltin = vi.fn();

    render(
      <ModelPickerDialog
        open
        onOpenChange={vi.fn()}
        builtinModel="requesty/anthropic/claude-sonnet-4.6"
        onPickBuiltin={onPickBuiltin}
      />,
    );

    expect(
      screen.getByText(
        /repli via OpenRouter · envoi : anthropic\/claude-sonnet-4\.6/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Auto · FLM choisit · envoi : auto"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Aucune passerelle configurée sur le serveur pour ce modèle.",
      ),
    ).toBeInTheDocument();

    const disabledItem = screen.getByText("GPT-6 Astra").closest("[cmdk-item]");
    expect(disabledItem).not.toBeNull();
    expect(disabledItem).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByText("GPT-6 Astra"));
    expect(onPickBuiltin).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("Claude Sonnet 4.6"));
    expect(onPickBuiltin).toHaveBeenCalledWith(
      "requesty/anthropic/claude-sonnet-4.6",
    );
  });

  it("renders the model usage badge with explicit fallback details", () => {
    const { container } = render(
      <ModelUsageBadge
        model={{
          requestedModel: "requesty/anthropic/claude-sonnet-4.6",
          requestedLabel: "Claude Sonnet 4.6",
          mode: "exact",
          provider: "openrouter",
          providerLabel: "OpenRouter",
          sentModel: "anthropic/claude-sonnet-4.6",
          servedModel: "anthropic/claude-sonnet-4.6",
          fallback: true,
          failedProviders: ["Requesty"],
          fallbackReason: "échec de Requesty",
        }}
      />,
    );
    expect(container.querySelector("[data-fallback='true']")).not.toBeNull();
    expect(
      screen.getByText(
        /Repli · Claude Sonnet 4\.6 · précis · servi par OpenRouter/,
      ),
    ).toBeInTheDocument();
    const detail = container.querySelector(".mwx-model-usage-detail");
    expect(detail?.textContent).toContain(
      "envoi : anthropic/claude-sonnet-4.6",
    );
    expect(detail?.textContent).toContain(
      "servi : anthropic/claude-sonnet-4.6",
    );
    expect(detail?.textContent).toContain("repli : échec de Requesty");
  });
});

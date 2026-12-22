import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ModelBrandIcon } from "@/components/luna/model-brand-icon";
import { ModelPickerDialog } from "@/components/luna/model-picker-dialog";
import { BUILTIN_MODELS } from "@/lib/types";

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
    expect(screen.getByText("Claude Sonnet 4.5")).toBeInTheDocument();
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

    fireEvent.click(screen.getByText("Claude Sonnet 4.5"));

    expect(onPickBuiltin).toHaveBeenCalledWith(
      "requesty/anthropic/claude-sonnet-4-5",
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
});

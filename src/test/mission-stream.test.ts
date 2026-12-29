import { afterEach, describe, expect, it, vi } from "vitest";
import {
  consumeMissionStream,
  type MissionStreamEvent,
} from "@/lib/mission-stream";
import { callLuna } from "@/server/provider";

describe("consumeMissionStream", () => {
  it("reconstruit les événements SSE coupés entre plusieurs chunks", async () => {
    const events: MissionStreamEvent[] = [];
    const encoder = new TextEncoder();
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode('data: {"type":"delta","te'));
          controller.enqueue(
            encoder.encode(
              'xt":"Bonjour"}\n\ndata: {"type":"error","error":"fin"}\n\n',
            ),
          );
          controller.close();
        },
      }),
    );
    await consumeMissionStream(response, (event) => events.push(event));
    expect(events).toEqual([
      { type: "delta", text: "Bonjour" },
      { type: "error", error: "fin" },
    ]);
  });
});

describe("callLuna streaming", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("relaie les deltas SSE du fournisseur compatible OpenAI", async () => {
    vi.stubEnv("XKIRO_API_KEY", "");
    vi.stubEnv("ORCAROUTER_API_KEY", "");
    vi.stubEnv("REQUESTY_API_KEY", "requesty-test");
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("COHERE_API_KEY", "");
    vi.stubEnv("LOVABLE_API_KEY", "");
    vi.stubEnv("OPENROUTER_API_KEY", "");
    const frames = [
      'data: {"model":"google/gemma-4-31b-it","choices":[{"delta":{"content":"Bonjour "}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"Luna"}}]}\n\n',
      "data: [DONE]\n\n",
    ];
    const encoder = new TextEncoder();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            for (const frame of frames)
              controller.enqueue(encoder.encode(frame));
            controller.close();
          },
        }),
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const deltas: string[] = [];
    const result = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "requesty/google/gemma-4-31b-it",
      "standard",
      (delta) => deltas.push(delta),
    );
    expect(result.content).toBe("Bonjour Luna");
    expect(result.provider).toBe("requesty");
    expect(result.model.requestedModel).toBe("requesty/google/gemma-4-31b-it");
    expect(result.model.sentModel).toBe("google/gemma-4-31b-it");
    expect(result.model.servedModel).toBe("google/gemma-4-31b-it");
    expect(result.model.mode).toBe("exact");
    expect(result.model.fallback).toBe(false);
    expect(deltas).toEqual(["Bonjour ", "Luna"]);
    const requestBody = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit).body),
    ) as { stream?: boolean };
    expect(requestBody.stream).toBe(true);
  });
});

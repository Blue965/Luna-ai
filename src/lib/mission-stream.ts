/**
 * Flux temps réel du chat Luna (SSE sur POST).
 *
 * Le serveur émet des événements JSON ligne par ligne :
 *   - conversation : identifiant de la conversation créée / utilisée ;
 *   - delta        : fragment de la réponse finale affichée en direct ;
 *   - activity     : outil Roblox terminé pendant le tour ;
 *   - done         : réponse complète persistée (plans, exports, activité) ;
 *   - error        : erreur lisible côté client.
 */
import type { MissionActivity, MissionChatResponse } from "@/lib/types";

export type MissionStreamEvent =
  | { type: "conversation"; conversationId: string }
  | { type: "delta"; text: string }
  | { type: "activity"; activity: MissionActivity }
  | { type: "done"; data: MissionChatResponse }
  | { type: "error"; error: string };

/** Lit un flux SSE et appelle `onEvent` pour chaque événement JSON valide. */
export async function consumeMissionStream(
  response: Response,
  onEvent: (event: MissionStreamEvent) => void,
): Promise<void> {
  if (!response.body) throw new Error("Flux de réponse indisponible.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const emit = (block: string) => {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""))
      .join("\n");
    if (!data || data === "[DONE]") return;
    try {
      const event = JSON.parse(data) as MissionStreamEvent;
      if (event && typeof event === "object" && "type" in event) onEvent(event);
    } catch {
      /* Événement partiel ou keep-alive : on l'ignore. */
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = /\r?\n\r?\n/.exec(buffer);
      while (boundary && boundary.index !== undefined) {
        emit(buffer.slice(0, boundary.index));
        buffer = buffer.slice(boundary.index + boundary[0].length);
        boundary = /\r?\n\r?\n/.exec(buffer);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) emit(buffer);
  } finally {
    reader.releaseLock();
  }
}

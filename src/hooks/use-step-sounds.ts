import { useCallback, useEffect, useRef } from "react";
import type { StepSound } from "@/lib/plan-sound-events";

/** Short locally synthesized cues; never autoplay before a user gesture. */
export function useStepSounds(enabled: boolean) {
  const audio = useRef<AudioContext | null>(null);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  useEffect(() => () => { void audio.current?.close(); }, []);

  const unlock = useCallback(() => {
    if (!enabledRef.current) return;
    try {
      audio.current ??= new AudioContext();
      void audio.current.resume().catch(() => undefined);
    } catch { /* Audio is optional on unsupported browsers. */ }
  }, []);

  const play = useCallback((sounds: StepSound[]) => {
    const context = audio.current;
    if (!enabledRef.current || !context || context.state !== "running") return;
    // Coalesce polling updates: error takes priority, then completion.
    const kind = sounds.includes("error") ? "error" : sounds.includes("success") ? "success" : sounds[0];
    if (!kind) return;
    const notes = kind === "success" ? [660, 880] : kind === "error" ? [330, 220] : [520];
    notes.forEach((frequency, index) => {
      const start = context.currentTime + index * 0.12;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.055, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.11);
      oscillator.connect(gain); gain.connect(context.destination);
      oscillator.start(start); oscillator.stop(start + 0.12);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    });
  }, []);
  return { unlock, play };
}
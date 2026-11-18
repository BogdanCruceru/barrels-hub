import type { AttentionOverviewDto } from "@barrels/contracts";
import { useEffect, useRef, useState } from "react";

interface SoundSession {
  context: AudioContext;
  after: number;
  seen: Set<string>;
}

export interface ConversationSoundControl {
  enabled: boolean;
  unavailable: boolean;
  toggle(): void;
}

function closeAudio(context: AudioContext): void {
  if (context.state !== "closed") void context.close().catch(() => undefined);
}

function playTone(context: AudioContext): void {
  const now = context.currentTime;
  const tone = context.createOscillator();
  const volume = context.createGain();
  tone.frequency.value = 600;
  volume.gain.setValueAtTime(0, now);
  volume.gain.linearRampToValueAtTime(0.05, now + .02);
  volume.gain.linearRampToValueAtTime(0, now + .20);
  tone.connect(volume).connect(context.destination);
  tone.start(now);
  tone.stop(now + .20);
}

export function useConversationSound(
  identity: string | undefined,
  overview: AttentionOverviewDto | undefined,
): ConversationSoundControl | undefined {
  const session = useRef<SoundSession | undefined>(undefined);
  const [state, setState] = useState<{ identity: string; enabled: boolean; unavailable: boolean }>();
  const enabled = state?.identity === identity && state?.enabled === true;

  useEffect(() => {
    // On return to the foreground, any notices received while away are visual only.
    const advance = () => { if (session.current) session.current.after = Date.now(); };
    window.addEventListener("focus", advance);
    document.addEventListener("visibilitychange", advance);
    return () => {
      window.removeEventListener("focus", advance);
      document.removeEventListener("visibilitychange", advance);
      if (session.current) closeAudio(session.current.context);
      session.current = undefined;
    };
  }, [identity]);

  useEffect(() => {
    const active = session.current;
    if (!enabled || !active || !overview) return;
    let hasNewMessage = false;
    for (const item of overview.entries) {
      if (item.kind !== "conversation" || active.seen.has(item.id)) continue;
      active.seen.add(item.id);
      if (!item.read && Date.parse(item.createdAt ?? "") > active.after) hasNewMessage = true;
    }
    if (hasNewMessage && active.context.state === "running" &&
      document.visibilityState === "visible" && document.hasFocus()) {
      playTone(active.context);
    }
  }, [enabled, overview]);

  if (!identity) return undefined;
  return {
    enabled,
    unavailable: state?.identity === identity && state.unavailable,
    toggle() {
      if (session.current) {
        closeAudio(session.current.context);
        session.current = undefined;
        setState({ identity, enabled: false, unavailable: false });
        return;
      }
      try {
        const context = new AudioContext();
        const active = {
          context, after: Date.now(),
          seen: new Set((overview?.entries ?? []).filter(item => item.kind === "conversation").map(item => item.id)),
        };
        session.current = active;
        setState({ identity, enabled: true, unavailable: false });
        void context.resume().catch(() => {
          if (session.current !== active) return;
          session.current = undefined;
          closeAudio(context);
          setState({ identity, enabled: false, unavailable: true });
        });
      } catch {
        setState({ identity, enabled: false, unavailable: true });
      }
    },
  };
}

// Uses the short two-note Inbox sound from the project's notifications.ts.
let audio: AudioContext | undefined;
export async function prepareCommunicationAudio() {
  try {
    if (!window.AudioContext) return;
    audio ??= new window.AudioContext();
    if (audio.state === "suspended") await audio.resume();
  } catch {
    /* The browser or the device can keep audio disabled. */
  }
}
export function playCommunicationTone() {
  if (!audio || audio.state !== "running") return;
  try {
    const oscillator = audio.createOscillator(),
      gain = audio.createGain(),
      now = audio.currentTime;
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(880, now);
    oscillator.frequency.setValueAtTime(1175, now + 0.11);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
    };
    oscillator.start();
    oscillator.stop(now + 0.27);
  } catch {
    /* Visual indicators remain available when audio is interrupted. */
  }
}

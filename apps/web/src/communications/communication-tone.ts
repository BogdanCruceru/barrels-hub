// Keep the two pitches of the project's Inbox chime.
let audio: AudioContext | undefined;
export function communicationAudioReady(): boolean {
  return audio?.state === "running";
}
export async function prepareCommunicationAudio() {
  try {
    if (!window.AudioContext) return;
    if (!audio || audio.state === "closed") audio = new window.AudioContext();
    if (audio.state !== "running") await audio.resume();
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
    oscillator.frequency.setValueAtTime(1175, now + 0.14);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.015);
    // Sustain both notes before the release, including the second pitch.
    gain.gain.setValueAtTime(0.16, now + 0.26);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
    };
    oscillator.start();
    oscillator.stop(now + 0.35);
  } catch {
    /* Visual indicators remain available when audio is interrupted. */
  }
}

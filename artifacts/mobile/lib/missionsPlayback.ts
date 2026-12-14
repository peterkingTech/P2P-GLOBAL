import { useSyncExternalStore } from "react";
import { Platform } from "react-native";

// One sound setting for every Missions video and photo song, like Instagram: tap the speaker once and every post
// after that plays with (or without) sound. Web browsers block autoplay with sound until the person interacts, so on
// the web posts start muted; on phones they start with sound.

let muted = Platform.OS === "web";
const listeners = new Set<() => void>();

export function setMissionsMuted(v: boolean) {
  if (v === muted) return;
  muted = v;
  for (const l of listeners) l();
}
export function toggleMissionsMuted() { setMissionsMuted(!muted); }

export function useMissionsMuted(): boolean {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
    () => muted,
    () => muted,
  );
}

// Web: browsers allow sound only after the person interacts with the page. The first tap or key press anywhere turns
// Missions sound on (like opening Instagram and tapping once); the speaker button still turns it off again.
if (Platform.OS === "web" && typeof window !== "undefined") {
  const first = () => {
    window.removeEventListener("pointerdown", first, true);
    window.removeEventListener("keydown", first, true);
    setMissionsMuted(false);
  };
  window.addEventListener("pointerdown", first, true);
  window.addEventListener("keydown", first, true);
}

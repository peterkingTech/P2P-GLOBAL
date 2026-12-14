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

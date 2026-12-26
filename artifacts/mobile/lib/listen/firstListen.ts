// First listen → pick your P2P Voice (owner request 2026-12-01, built 2026-12-26).
// The first time someone listens to P2P audio in a language they haven't chosen a voice for, the player pauses,
// opens the voice list and asks them to pick a favourite (or keep P2P's voice); then listening carries on from the
// same place with that voice. Asked once per language per account on this phone. Never for official narration
// (when the listener keeps it first), never when the content can't be read by a P2P Voice.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getOfflineUser } from "@/lib/offline";
import { getVoicePrefs, isEligibleKind } from "@/lib/voices";
import type { ListenContent } from "./engine";

const base = (l: string) => String(l ?? "").toLowerCase().split(/[-_]/)[0];
const KEY = () => `p2p.voices.firstAsked:${getOfflineUser() ?? "anon"}`;
let asked: Set<string> | null = null;
let askedFor = "";

async function load(): Promise<Set<string>> {
  const k = KEY();
  if (asked && askedFor === k) return asked;
  askedFor = k;
  try { asked = new Set(JSON.parse((await AsyncStorage.getItem(k)) || "[]") as string[]); } catch { asked = new Set(); }
  return asked;
}

/** Should the voice list open before this content plays on? */
export async function shouldAskVoice(content: ListenContent | null | undefined): Promise<boolean> {
  if (!content || !getOfflineUser()) return false;
  if (!isEligibleKind(content.kind ?? "general")) return false;
  const prefs = getVoicePrefs();
  if (content.narration && prefs.preferOfficial) return false;   // a studio recording reads it
  const lang = base(content.language);
  if (prefs.byLanguage[lang]) return false;                      // already chose a voice for this language
  return !(await load()).has(lang);
}

export async function markVoiceAsked(language: string): Promise<void> {
  const s = await load();
  s.add(base(language));
  try { await AsyncStorage.setItem(KEY(), JSON.stringify([...s])); } catch { /* asked again next time */ }
}

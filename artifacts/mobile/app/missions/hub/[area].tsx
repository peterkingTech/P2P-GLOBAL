import React from "react";
import { useLocalSearchParams } from "expo-router";
import MissionsHome from "@/components/missions/MissionsHome";

// Discover, Create and My Missions (owner 2026-12-14): these were tabs beside the Feed. The tabs are gone — Missions
// is now the full-screen feed — but each one opens from the feed's top-right icons with exactly the same content
// and behaviour as its tab had. Nothing was removed.
export default function MissionsHubScreen() {
  const { area } = useLocalSearchParams<{ area?: string }>();
  const a = area === "create" || area === "mine" ? area : "discover";
  return <MissionsHome standaloneArea={a} />;
}

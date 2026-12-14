import React from "react";
import { useLocalSearchParams } from "expo-router";
import FullFeed from "@/components/missions/FullFeed";

// The Missions feed as a screen of its own (deep links, "Reels"-style entry points). Same feed as More → Missions.
export default function MissionsFeedScreen() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <FullFeed initialTab={tab === "following" ? "following" : "forYou"} />;
}

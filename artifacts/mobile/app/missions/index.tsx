import React from "react";
import { Redirect } from "expo-router";
import { MISSIONS_ROUTE } from "@/lib/moreRoutes";

// /missions — kept for old links, notifications and older builds. Since 2026-12-12 (owner: "change Missions with
// About P2P on the More tab") Missions is a full screen inside the More tab (Prayer | Discover | Missions) with Feed,
// Discover, Create and My Missions (components/missions/MissionsHome.tsx). The mission story, field, focus, Learn and
// Go screens are unchanged and still open from there. Nothing was deleted.
export default function MissionsRedirect() {
  return <Redirect href={MISSIONS_ROUTE as any} />;
}
